/**
 * Admin Share Review - 资源审查（无效/无树候选队列，2026-10-13）
 *
 * 人工审查 + 硬删入口（非 LLM）：按维度圈出候选，硬删前强制复检
 * （重新跑链接探测，仍判 linkStatus=2 才放行）。复检与删除复用既有接口：
 * - 复检：POST /api/share/link-check { ids, limit } + WS share:link-check:{jobId}:*
 * - 删活行：batch-delete（软删）→ batch-hard-delete（物理删）两步双保险
 * - 删回收站行：直接 batch-hard-delete（该批已经过 shareMaintain 14 天软删门槛）
 * 范式照抄 views/admin/share/items（useSearchTable + 多选 + useShareAsyncJob）。
 *
 * 后端契约：
 * - GET /api/admin/share/review/summary   各维度候选计数
 * - GET /api/admin/share/review/list      候选分页（dimension=invalid|invalidNoTree|noTree|recycled）
 */

import { defineComponent, ref, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Tag, message } from '@pkg/ui'
import { useSearchTable, formatDate } from '@pkg/core'
import { useConfirmAction, assertBatchLimit } from '@/composables/useConfirmAction'
import { useShareAsyncJob } from '@/composables/useShareAsyncJob'
import { useRowSelection } from '@/composables/useRowSelection'
import BatchSelection from '../components/BatchSelection'
import {
  adminReviewSummary,
  adminReviewList,
  adminLinkCheck,
  adminBatchDeleteShare,
  adminBatchHardDeleteShare,
  type ShareReviewSummary,
  type ShareReviewRow,
  type ShareReviewDimension,
  type LinkCheckProgress,
  type LinkCheckSummary
} from '@/api/share'
import { LINK_STATUS_TAG_LABEL, tagText } from '@/constants/share'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '资源审查',
  order: 30,
  requiresAuth: true,
  role: 'admin',
  // 数据列表页锁高：卡片锁到内容区视口，表格内部滚动（照条目管理页先例）
  fillHeight: true
}

interface DimensionConfig {
  key: ShareReviewDimension
  /** i18n key（.docs/11-25）：卡片渲染时 t 解析 */
  labelKey: string
  descKey: string
  /** 该维度允许的动作（硬删候选才允许；noTree 仅参考） */
  canRecheck: boolean
  canHardDelete: boolean
}

const DIMENSIONS: DimensionConfig[] = [
  { key: 'invalid', labelKey: 'shareAdmin.review.segInvalid', descKey: 'shareAdmin.review.segInvalidDesc', canRecheck: true, canHardDelete: true },
  { key: 'invalidNoTree', labelKey: 'shareAdmin.review.segInvalidNoTree', descKey: 'shareAdmin.review.segInvalidNoTreeDesc', canRecheck: true, canHardDelete: true },
  { key: 'noTree', labelKey: 'shareAdmin.review.segNoTree', descKey: 'shareAdmin.review.segNoTreeDesc', canRecheck: true, canHardDelete: false },
  { key: 'recycled', labelKey: 'shareAdmin.review.segRecycled', descKey: 'shareAdmin.review.segRecycledDesc', canRecheck: false, canHardDelete: true }
]

export default defineComponent({
  name: 'AdminShareReview',
  setup() {
    // ---- 组合式 API / 审核维度与汇总统计 ----
    const { t } = useI18n()
    const dimension = ref<ShareReviewDimension>('invalid')
    const summary = ref<ShareReviewSummary | null>(null)

    const dimensionConf = () => DIMENSIONS.find(d => d.key === dimension.value)!

    const refreshSummary = async () => {
      const res = await adminReviewSummary()
      if (res?.isSuccess()) summary.value = res.getData()
    }
    onMounted(refreshSummary)

    // ========== 多选（§17.3：table 函数式，rowSelection 经 makeRowSelection 引用外部 ref） ==========
    // ---- 表格装配（useSearchTable：按维度查列表）+ 选中行 ----
    const { selectedRowKeys, makeRowSelection, clearSelection } = useRowSelection()

    const { Table, refresh } = useSearchTable({
      key: 'admin-share-review',
      className: 'admin-share-review',
      requestURL: '/api/admin/share/review/list',
      filter: { list: [] },
      onInterceptRequest: (params) => ({
        current: params.current,
        size: params.size,
        dimension: dimension.value
      }),
      table: () => ({
        rowSelection: makeRowSelection(),
        columns: [
          {
            dataIndex: 'title',
            title: t('shareAdmin.col.title'),
            width: 280,
            fixed: 'left',
            ellipsis: true
          },
          { dataIndex: 'platform', title: t('shareAdmin.col.platform'), width: 90 },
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
            dataIndex: 'linkCheckReason',
            title: t('shareAdmin.review.colVerdict'),
            width: 220,
            ellipsis: true,
            customRender: ({ text }: any) => text || '-'
          },
          {
            dataIndex: 'extractCode',
            title: t('shareAdmin.col.extractCode'),
            width: 90,
            customRender: ({ text }: any) => text || '-'
          },
          {
            dataIndex: 'status',
            title: t('shareAdmin.review.colOpStatus'),
            width: 90,
            customRender: ({ text }: any) =>
              text === 0
                ? t('shareAdmin.status.on')
                : text === 1
                  ? t('shareAdmin.status.off')
                  : String(text)
          },
          {
            dataIndex: 'linkCheckedAt',
            title: t('shareAdmin.review.colCheckedAt'),
            width: 160,
            customRender: ({ text }: any) => formatDate(text) || '-'
          },
          {
            dataIndex: 'deletedAt',
            title: t('shareAdmin.review.colSoftDeletedAt'),
            width: 160,
            customRender: ({ text }: any) => formatDate(text) || '-'
          }
        ]
      })
    }, {
      toolbar: () => {
        const conf = dimensionConf()
        const count = selectedRowKeys.value.length
        return (
          <div class="admin-share-review-batch-bar">
            {count > 0 && (
              <BatchSelection count={count} onClear={clearSelection}>
                {conf.canRecheck && (
                  <Button loading={recheckJob.active.value} onClick={handleRecheckSelected}>
                    {t('shareAdmin.review.recheckBtn')}
                  </Button>
                )}
                {conf.canHardDelete && (
                  <Button type="primary" danger onClick={handleHardDeleteSelected}>
                    {t('shareAdmin.review.hardDeleteBtn')}
                  </Button>
                )}
              </BatchSelection>
            )}
          </div>
        )
      }
    })

    // ========== 复检（useShareAsyncJob：link-check 精确 ids + WS 进度 + 安全超时） ==========
    // ---- 批量作业：复核链接 / 彻底删除 + 维度切换 ----
    const recheckJob = useShareAsyncJob<LinkCheckProgress['summary'], LinkCheckSummary>({
      msgKey: 'admin-share-review-recheck',
      emptyMessage: t('shareAdmin.review.recheckEmpty'),
      runningLabel: t('shareAdmin.review.recheckRunning'),
      topicPrefix: 'share:link-check',
      // 单条探测数秒级；估 5s/条 + 60s 缓冲
      estimateMsPerItem: 5_000,
      bufferMs: 60_000,
      start: () => adminLinkCheck({ ids: selectedRowKeys.value, limit: 100 }),
      formatProgress: (s, c, total) =>
        t('shareAdmin.jobs.linkProgress', {
          current: c,
          total,
          valid: s.valid,
          invalid: s.invalid,
          error: s.error,
        }),
      formatDone: (s, total) =>
        t('shareAdmin.jobs.linkDone', {
          valid: s.valid,
          invalid: s.invalid,
          error: s.error,
          total,
        }),
      onFinished: () => {
        // 复检翻白（变有效/异常）的行自动移出候选：刷新列表与统计卡
        refresh()
        refreshSummary()
      }
    })

    const handleRecheckSelected = () => {
      const ids = selectedRowKeys.value
      if (!ids.length) {
        message.warning(t('shareAdmin.review.pickRecheck'))
        return
      }
      // link-check 精确 ids 模式同样受 limit 上限（100）约束
      if (!assertBatchLimit(ids, 100, t('shareAdmin.review.recheckVerb'))) return
      recheckJob.run()
      clearSelection()
    }

    // ========== 批量硬删（活行：软删 → 硬删两步；回收站：直接硬删） ==========
    const handleHardDeleteSelected = () => {
      const ids = selectedRowKeys.value
      if (!ids.length) {
        message.warning(t('shareAdmin.review.pickDelete'))
        return
      }
      if (!assertBatchLimit(ids, 500, t('shareAdmin.review.deleteVerb'))) return
      const recycled = dimension.value === 'recycled'
      // useConfirmAction：危险确认弹窗统一（与 share/list 批量操作同款；失败提示由 api 层 reqToast 处理）
      useConfirmAction({
        title: t('shareAdmin.review.hardTitle'),
        width: 560,
        content: () => (
          <>
            {t('shareAdmin.review.hardContent', { n: ids.length })}
            {recycled
              ? t('shareAdmin.review.hardCondSoft')
              : t('shareAdmin.review.hardCondLive')}
            {t('shareAdmin.review.hardWarn')}
          </>
        ),
        confirmText: t('shareAdmin.review.hardOk'),
        danger: true,
        onConfirm: async () => {
          if (!recycled) {
            // 硬删接口仅对已软删行生效：活行先批量软删（前端契约双步，任何一步失败即中止）
            const softRes = await adminBatchDeleteShare(ids)
            if (!softRes?.isSuccess()) return
          }
          const res = await adminBatchHardDeleteShare(ids)
          if (res?.isSuccess()) {
            const { deleted, skipped } = res.getData() ?? {}
            message.success(t('shareAdmin.review.hardDone', { deleted: deleted ?? 0, skipped: skipped ?? 0 }))
          }
          clearSelection()
          refresh()
          refreshSummary()
        }
      })
    }

    // ========== 维度统计卡（点击切换维度；Table 以维度为 key 重挂载回到第 1 页） ==========
    const handleSwitchDimension = (key: ShareReviewDimension) => {
      if (dimension.value === key) return
      dimension.value = key
      clearSelection()
    }

    // ---- 渲染辅助：汇总卡片 / 主渲染 ----
    const renderSummaryCards = () => (
      <div class="admin-share-review-cards">
        {DIMENSIONS.map(d => (
          <button
            key={d.key}
            type="button"
            class={[
              'admin-share-review-cards__item',
              dimension.value === d.key && 'admin-share-review-cards__item--active'
            ]}
            onClick={() => handleSwitchDimension(d.key)}
          >
            <span class="admin-share-review-cards__label">{t(d.labelKey)}</span>
            <span class="admin-share-review-cards__count">{summary.value?.[d.key] ?? '-'}</span>
            <span class="admin-share-review-cards__desc">{t(d.descKey)}</span>
          </button>
        ))}
      </div>
    )

    return () => (
      <div class="admin-share-review-page">
        {renderSummaryCards()}
        {/* key=维度：切换即重挂载列表（回到第 1 页，避免残留页码越界） */}
        <Table key={dimension.value} />
      </div>
    )
  }
})
