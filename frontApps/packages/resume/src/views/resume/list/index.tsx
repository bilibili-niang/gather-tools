import './index.scss'
import { defineComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useSearchTable, useTableAction, useModal, $resumeDelete, $resumeCopy, $resumeRename, $resumeShareToggle, formatDate } from '@pkg/core'
import { Image, Input, Switch, Tag, message } from '@pkg/ui'
import { commonDelete, copyText } from '@pkg/utils'

/** 简历语言 (2026-11-12 扩展⑨多语言) */
const LANG_OPTIONS = [
  { label: '中文', value: 'zh' },
  { label: 'English', value: 'en' }
]
const langLabel = (v: any) => (v === 'en' ? 'EN' : '中文')

export default defineComponent({
  setup() {
    const router = useRouter()

    // 重命名弹窗 (2026-11-12 扩展④: useModal 命令式, §17.10)
    let renameModal: { close?: () => void } | null = null
    const renameValue = ref('')
    const renameId = ref('')
    const openRename = (record: any) => {
      renameId.value = String(record.id)
      renameValue.value = String(record.title || '')
      renameModal = useModal({
        title: '重命名简历',
        width: 420,
        content: () => (
          <div class="resume-rename-body">
            <Input
              modelValue={renameValue.value}
              onUpdate:modelValue={(v: any) => (renameValue.value = v)}
              placeholder="请输入新标题"
              maxLength={100}
              autofocus
            />
          </div>
        ),
        actions: () => (
          <>
            <button type="button" class="resume-rename-cancel" onClick={() => renameModal?.close?.()}>取消</button>
            <button
              type="button"
              class="resume-rename-ok"
              onClick={async () => {
                const title = renameValue.value.trim()
                if (!title) {
                  message.warning('标题不能为空')
                  return
                }
                const res: any = await $resumeRename(renameId.value, title)
                if (!res?.success) {
                  message.error(res?.msg || '重命名失败')
                  return
                }
                message.success('重命名成功')
                renameModal?.close?.()
                refresh()
              }}
            >确定</button>
          </>
        )
      })
    }

    // 复制 (2026-11-12 扩展④: 服务端深拷贝, 成功刷新列表)
    const onCopy = async (record: any) => {
      const res: any = await $resumeCopy(record.id)
      if (!res?.success) {
        message.error(res?.msg || '复制失败')
        return
      }
      message.success(`已复制为「${res?.data?.title || record.title + ' 副本'}」`)
      refresh()
    }

    /** 公开分享链接 (免登录 view 页, 与编辑页开关同后端契约) */
    const shareLinkOf = (record: any) => `${window.location.origin}/resume/view/${record.id}`

    // 列表内直接切换公开状态 (2026-11-19: 列表页补公开状态展示/切换/链接复制)
    const onTogglePublic = async (record: any, checked: boolean) => {
      const next: 0 | 1 = checked ? 1 : 0
      const res: any = await $resumeShareToggle(record.id, next)
      if (!res?.success) {
        message.error(res?.msg || '切换失败')
        refresh()
        return
      }
      message.success(next === 1 ? '已开启公开分享' : '已关闭公开分享')
      if (next === 1) void copyText(shareLinkOf(record), '分享链接已复制到剪贴板')
      refresh()
    }

    // 复制公开链接 (仅 isPublic=1 的行出现)
    const onCopyLink = (record: any) => void copyText(shareLinkOf(record), '公开链接已复制')

    // 函数式列配置: 每次渲染重建, 操作列闭包引用下方 refresh (2026-11-12: 删除动态列死代码, 补操作列)
    const buildColumns = () => [
      { dataIndex: 'id', title: 'ID', width: 100 },
      { dataIndex: 'title', title: '标题', width: 200 },
      {
        dataIndex: 'lang',
        title: '语言',
        width: 80,
        customRender: ({ text }: any) => <Tag color={text === 'en' ? 'processing' : 'default'}>{langLabel(text)}</Tag>
      },
      {
        dataIndex: 'isPublic',
        title: '公开',
        width: 90,
        customRender: ({ record }: any) => (
          <Switch
            size="small"
            checked={Number(record.isPublic) === 1}
            onChange={(checked) => onTogglePublic(record, Boolean(checked))}
          />
        )
      },
      {
        dataIndex: 'img',
        title: '封面',
        width: 120,
        customRender: ({ text }: any) => (text ? <Image src={text} width={60}/> : '-')
      },
      {
        dataIndex: 'updatedAt',
        title: '更新时间',
        width: 180,
        customRender: ({ text }: any) => formatDate(text || '')
      },
      {
        title: '操作',
        key: 'action',
        width: 280,
        fixed: 'right' as const,
        customRender: ({ record }: any) =>
          useTableAction({
            list: [
              { title: '编辑', onClick: () => router.push(`/resume/create?id=${record.id}`) },
              { title: '重命名', onClick: () => openRename(record) },
              { title: '复制', onClick: () => onCopy(record) },
              // 仅公开行出现「复制链接」(2026-11-19 列表页公开交互)
              ...(Number(record.isPublic) === 1
                ? [{ title: '复制链接', onClick: () => onCopyLink(record) }]
                : []),
              {
                title: '删除',
                type: 'danger',
                onClick: () =>
                  commonDelete(
                    { name: record.title || '未命名简历', id: record.id, tip: '删除简历' },
                    $resumeDelete,
                    refresh
                  )
              }
            ]
          })
      }
    ]

    const { Table, refresh } = useSearchTable({
      requestURL: '/api/resume/list',
      // 标题关键字 + 语言筛选 (2026-11-12 扩展④/⑨)
      filter: () => ({
        list: [
          { key: 'keyword', label: '标题', type: 'input', flex: 3 },
          { key: 'lang', label: '语言', type: 'select', flex: 2, options: LANG_OPTIONS }
        ]
      }),
      table: () => ({ columns: buildColumns() })
    })

    return () => <Table/>
  }
})
