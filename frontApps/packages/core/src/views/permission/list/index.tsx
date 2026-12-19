/**
 * 权限点管理业务页面
 * 上游使用：apps/admin/src/views/permission/list/index.tsx
 * 职责：权限码查询、类型/状态筛选、启停、手工补码与前端清单同步
 * 数据源：/api/permission/list
 * Props：构建期内联的前端权限清单 manifest
 */
import { defineComponent, ref, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSearchTable, useTableAction } from '../../../components/search-table'
import { Button, Tag, Input, Select, message } from '@pkg/ui'
import useModal from '../../../hooks/useModal'
import {
  getPermissionList,
  updatePermissionStatus,
  createManualPermission,
  syncFrontendManifest,
  type FrontendPermissionManifest
} from '../../../api/permission'
import './index.scss'

/** type → 展示（Tag 色用 antd 合法预设，勿用 danger 等非法值） */
const TYPE_META: Record<number, { color: string; textKey: string }> = {
  1: { color: 'blue', textKey: 'perm.type.page' },
  2: { color: 'cyan', textKey: 'perm.type.section' },
  3: { color: 'geekblue', textKey: 'perm.type.button' },
  4: { color: 'orange', textKey: 'perm.type.api' }
}

const TYPE_OPTIONS = [
  { labelKey: 'perm.type.pageOpt', value: 1 },
  { labelKey: 'perm.type.sectionOpt', value: 2 },
  { labelKey: 'perm.type.buttonOpt', value: 3 },
  { labelKey: 'perm.type.apiOpt', value: 4 }
]

/** labelKey → antd label（filter 工厂/弹窗打开时求值，语言切换安全） */
const withLabels = (opts: { labelKey: string; value: number }[], translate: (k: string) => string) =>
  opts.map((o) => ({ label: translate(o.labelKey), value: o.value }))

const STATUS_OPTIONS = [
  { labelKey: 'perm.status.on', value: 1 },
  { labelKey: 'perm.status.off', value: 0 }
]

/**
 * 权限点管理页（P2-4，需求 §7.3）
 * 定位：运维排查——查码 / 看 source / 启停 / 手工补码 / 同步前端清单；不做完整 CRUD。
 * manifest 由 app 层路由壳注入（构建期内联的 permission-manifest.json，与产物同源）。
 */
export default defineComponent({
  name: 'PermissionList',
  props: {
    manifest: {
      type: Object as PropType<FrontendPermissionManifest>,
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n()
    const { Table, refresh } = useSearchTable({
      key: 'permission-list',
      requestURL: '/api/permission/list',
      // 数字枚举显式转换、空串剔除（§17.3 后端参数规范化）
      onInterceptRequest: (params) => {
        const next = { ...params }
        for (const k of ['type', 'status']) {
          if (next[k] === '' || next[k] === null || next[k] === undefined) {
            delete next[k]
          } else {
            next[k] = Number(next[k])
          }
        }
        if (next.module === '') delete next.module
        if (next.code === '') delete next.code
        return next
      },
      toolbar: () => (
        <>
          <Button
            type="primary"
            onClick={() => {
              openCreateModal()
            }}
          >
            {t('perm.list.manualAdd')}
          </Button>
          <Button
            onClick={async () => {
              const res = await syncFrontendManifest(props.manifest)
              if (res?.isSuccess?.()) refresh()
            }}
          >
            {t('perm.list.syncManifest')}
          </Button>
        </>
      ),
      // 筛选条件：权限码（perm.field.code）、模块（perm.field.module）、类型（perm.field.type）、状态（perm.field.status）
      filter: () => ({
        list: [
          { key: 'code', label: t('perm.field.code'), type: 'input', fixed: true, config: { placeholder: t('perm.field.codePh') } },
          { key: 'module', label: t('perm.field.module'), type: 'input', config: { placeholder: t('perm.field.modulePh') } },
          { key: 'type', label: t('perm.field.type'), type: 'select', config: { options: withLabels(TYPE_OPTIONS, t), placeholder: t('perm.common.all') } },
          { key: 'status', label: t('perm.field.status'), type: 'select', config: { options: withLabels(STATUS_OPTIONS, t), placeholder: t('perm.common.all') } }
        ]
      }),
      // 表格列定义：权限码、名称、模块、类型、来源、状态、备注、操作
      table: () => ({
        columns: [
          {
            title: t('perm.field.code'),
            dataIndex: 'code',
            width: 220,
            customRender: ({ text }) => (text ? <code class="perm-list-code">{text}</code> : '-')
          },
          {
            title: t('perm.field.displayName'),
            dataIndex: 'name',
            width: 160,
            customRender: ({ text }) => text || '-'
          },
          {
            title: t('perm.field.module'),
            dataIndex: 'module',
            width: 110,
            customRender: ({ text }) => text || '-'
          },
          {
            title: t('perm.field.type'),
            dataIndex: 'type',
            width: 90,
            customRender: ({ text }) => {
              const meta = TYPE_META[text as number]
              return meta ? <Tag color={meta.color}>{t(meta.textKey)}</Tag> : <Tag>{String(text)}</Tag>
            }
          },
          {
            title: t('perm.field.source'),
            dataIndex: 'source',
            width: 90,
            customRender: ({ text }) =>
              text === 2 ? <Tag color="purple">{t('perm.list.manual')}</Tag> : <Tag color="default">{t('perm.list.auto')}</Tag>
          },
          {
            title: t('perm.field.status'),
            dataIndex: 'status',
            width: 90,
            customRender: ({ text }) =>
              text === 1 ? <Tag color="success">{t('perm.status.on')}</Tag> : <Tag color="default">{t('perm.status.off')}</Tag>
          },
          {
            title: t('perm.field.remark'),
            dataIndex: 'remark',
            ellipsis: true,
            customRender: ({ text }) => text || '-'
          },
          {
            title: t('perm.field.actions'),
            width: 100,
            fixed: 'right',
            // 操作按钮：启用/停用（perm.status.on / perm.status.off）
            customRender: ({ record }) => {
              return useTableAction({
                list: [
                  {
                    // 启停影响用户码并集（后端清缓存）；停用点仍保留存量授权
                    title: record.status === 1 ? t('perm.status.off') : t('perm.status.on'),
                    type: record.status === 1 ? 'danger' : 'default',
                    onClick: async () => {
                      const res = await updatePermissionStatus(record.id, record.status === 1 ? 0 : 1)
                      if (res?.isSuccess?.()) refresh()
                    }
                  }
                ]
              })
            }
          }
        ]
      })
    })

    // 手工补码（轻量弹窗，source=manual；module 由后端取码前缀）
    const openCreateModal = () => {
      const code = ref('')
      const name = ref('')
      const type = ref<number>(3)
      const remark = ref('')
      const submitting = ref(false)
      let modal: { destroy?: () => void } | null = null
      // §17.10 actions 渲染函数范式：Modal.open 的 footer 只认 footer/actions（okText/onOk 不出按钮）
      const doSubmit = async () => {
        if (submitting.value) return
        if (!code.value.trim() || !name.value.trim()) {
          message.warning(t('perm.list.fillRequired'))
          return
        }
        submitting.value = true
        try {
          const res = await createManualPermission({
            code: code.value.trim(),
            name: name.value.trim(),
            type: type.value,
            remark: remark.value.trim() || undefined
          })
          if (res?.isSuccess?.()) {
            refresh()
            modal?.destroy?.()
          }
          // 失败：api 层 reqToast 已提示，保持弹窗
        } finally {
          submitting.value = false
        }
      }
      modal = useModal({
        title: t('perm.list.manualAddTitle'),
        width: 480,
        content: () => (
          <div class="perm-list-create">
            <div class="perm-list-create-row">
              <span class="perm-list-create-label">{t('perm.field.code')}</span>
              <Input v-model:value={code.value} placeholder={t('perm.field.codeFormatPh')} />
            </div>
            <div class="perm-list-create-row">
              <span class="perm-list-create-label">{t('perm.field.displayName')}</span>
              <Input v-model:value={name.value} placeholder={t('perm.field.displayNamePh')} />
            </div>
            <div class="perm-list-create-row">
              <span class="perm-list-create-label">{t('perm.field.type')}</span>
              <Select
                class="perm-list-create-select"
                modelValue={type.value}
                onUpdate:modelValue={(v: number) => (type.value = v)}
                options={withLabels(TYPE_OPTIONS, t)}
              />
            </div>
            <div class="perm-list-create-row">
              <span class="perm-list-create-label">{t('perm.field.remark')}</span>
              <Input v-model:value={remark.value} placeholder={t('perm.field.remarkPh')} />
            </div>
          </div>
        ),
        actions: () => (
          <>
            <Button type="primary" loading={submitting.value} onClick={doSubmit}>
              {t('perm.list.add')}
            </Button>
            <Button onClick={() => modal?.destroy?.()}>{t('core.confirm.cancel')}</Button>
          </>
        )
      })
    }

    return () => (
      <>
        <Table />
      </>
    )
  }
})
