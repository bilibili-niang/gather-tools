/**
 * ItemEdgesModal - 条目成员资源弹窗
 *
 * 调详情接口（adminGetShareItem）列出成员资源关联边：
 * 资源标题/平台/链接状态/边状态/证据路径数；每行「查看资源」（2026-11-24：
 * 复用 composables/useShareDetail，useModal 取新 zIndex，叠层开资源详情弹窗，
 * 不需关闭本弹窗；「检测此链接」走共享 composables/useShareLinkCheck，完成后
 * 刷新详情同步链接状态）与「解绑边」按钮
 * （DELETE edge，确认文案含「若条目再无关联资源将一并删除」），
 * 解绑成功后刷新详情并通知宿主刷新列表。
 */

import { defineComponent, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Table, Tag } from '@pkg/ui'
import { useTableAction } from '@pkg/core'
import { commonDelete } from '@pkg/utils'
import { useShareDetail } from '@/composables/useShareDetail'
import { useShareLinkCheck } from '@/composables/useShareLinkCheck'
import {
  adminDeleteShareItemEdge,
  adminGetShareItem,
  type ItemManageShareEdge,
  type ShareItemAdminDetail,
  type ShareItemAdminRow
} from '@/api/share'
import {
  KIND_TAG_LABEL,
  LINK_STATUS_TAG_LABEL,
  PLATFORM_TAG_LABEL,
  SHARE_STATUS_TAG_LABEL,
  tagText
} from '@/constants/share'

/** 边状态展示（0 = 正常；1 = 停用；其余原始值兜底展示） */
const EDGE_STATUS_VIEW: Record<number, { labelKey: string; color: string }> = {
  0: { labelKey: 'shareAdmin.edge.normal', color: 'green' },
  1: { labelKey: 'shareAdmin.edge.disabled', color: 'orange' }
}

export default defineComponent({
  name: 'AdminShareItemEdgesModal',
  props: {
    item: { type: Object as () => ShareItemAdminRow, required: true }
  },
  emits: ['changed', 'close'],
  setup(props, { emit }) {
    // ---- 详情状态：加载态 / 条目关联详情 ----
    const { t } = useI18n()
    const loading = ref(false)
    const detail = ref<ShareItemAdminDetail | null>(null)

    // ---- 数据加载：按 shareId 拉条目关联边 ----
    const load = async () => {
      loading.value = true
      try {
        const res = await adminGetShareItem(props.item.id)
        if (res?.isSuccess()) {
          detail.value = res.getData()
        }
      } finally {
        loading.value = false
      }
    }
    onMounted(load)

    // 解绑边（commonDelete：确认 + 高危防线 + 提示统一；条目再无关联资源时后端会一并删除条目）
    // ---- 行操作：解绑关联边 / 链接检测 / 查看详情 ----
    const handleUnbind = (edge: ItemManageShareEdge) => {
      commonDelete(
        {
          name: edge.shareTitle,
          id: edge.shareId,
          tip: t('shareAdmin.edge.unbindTip'),
          // api 层成功静默（防批量场景刷屏），解绑成功提示由此处统一弹出
          successMsg: t('shareAdmin.edge.unbindDone'),
          okText: t('shareAdmin.edge.unbindOk'),
          customContent: (r: { name: string }) => (
            <>
              {t('shareAdmin.edge.unbindContent', { name: r.name })}
            </>
          )
        },
        (shareId: string) => adminDeleteShareItemEdge(props.item.id, shareId),
        // 通知宿主刷新列表（条目可能已随最后一条边被删除），再刷新本弹窗详情
        () => {
          emit('changed')
          void load()
        }
      )
    }

    // 查看资源 + 检测此链接（2026-11-24）：检测完成后刷新详情，链接状态列随结果更新
    const linkCheck = useShareLinkCheck({
      onFinished: () => {
        void load()
      }
    })
    const { openShareDetail } = useShareDetail({
      onLinkCheck: (shareId) => linkCheck.handleLinkCheck(shareId)
    })

    // ---- 关联表格列定义 / 主渲染 ----
    const columns = [
      {
        dataIndex: 'shareTitle',
        title: t('shareAdmin.col.title'),
        ellipsis: true,
        customRender: ({ text }: any) => text || '-'
      },
      {
        dataIndex: 'platform',
        title: t('shareAdmin.col.platform'),
        width: 100,
        customRender: ({ text }: any) => {
          const conf = PLATFORM_TAG_LABEL[text as string]
          return conf ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag> : text || '-'
        }
      },
      {
        dataIndex: 'linkStatus',
        title: t('shareAdmin.col.linkStatus'),
        width: 100,
        customRender: ({ text }: any) => {
          const conf = LINK_STATUS_TAG_LABEL[text as number]
          return conf ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag> : '-'
        }
      },
      {
        dataIndex: 'edgeStatus',
        title: t('shareAdmin.edge.edgeStatus'),
        width: 90,
        customRender: ({ text }: any) => {
          const conf = EDGE_STATUS_VIEW[text as number]
          return conf ? <Tag color={conf.color} size="small">{t(conf.labelKey)}</Tag> : String(text ?? '-')
        }
      },
      {
        dataIndex: 'evidence',
        title: t('shareAdmin.edge.evidence'),
        width: 100,
        customRender: ({ record }: any) => record.evidence?.paths?.length ?? 0
      },
      {
        dataIndex: 'actions',
        title: t('shareAdmin.col.actions'),
        width: 160,
        customRender: ({ record }: any) =>
          useTableAction({
            list: [
              { title: t('shareAdmin.edge.view'), onClick: () => openShareDetail(record.shareId) },
              { title: t('shareAdmin.edge.unbind'), type: 'danger', onClick: () => handleUnbind(record) }
            ]
          })
      }
    ]

    return () => {
      const kindConf = KIND_TAG_LABEL[props.item.kind]
      const shareStatusConf = SHARE_STATUS_TAG_LABEL[props.item.status]
      return (
        <div class="admin-share-items-edges">
          <div class="admin-share-items-edges__head">
            <span class="admin-share-items-edges__title" title={props.item.groupKey}>
              {detail.value?.title ?? props.item.title}
            </span>
            {kindConf && (
              <Tag color={kindConf.color} size="small">
                {tagText(kindConf, t)}
              </Tag>
            )}
            {shareStatusConf && (
              <Tag color={shareStatusConf.color} size="small">
                {tagText(shareStatusConf, t)}
              </Tag>
            )}
            <span class="admin-share-items-edges__count">
              {t('shareAdmin.edge.summary', { n: detail.value?.edges?.length ?? 0 })}
            </span>
          </div>
          <Table
            rowKey="shareId"
            size="small"
            loading={loading.value}
            columns={columns as any}
            dataSource={detail.value?.edges ?? []}
            pagination={false}
            scroll={{ y: 320 }}
          />
        </div>
      )
    }
  }
})
