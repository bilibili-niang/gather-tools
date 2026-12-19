/**
 * Admin Share Items - 条目管理（share_item 内容条目）
 *
 * 管理后台对内容条目的列表/编辑/隐藏/合并/删除/成员资源管理。
 * 范式照抄 views/admin/share/list（useSearchTable + useTableAction + routeMeta），
 * 布局高度机制采用 shareHealth 先例（routeMeta.fillHeight + st-* 稳定化链）。
 *
 * 后端契约：
 * - GET    /api/admin/share/items                列表（keyword/kind/matchStatus/status/externalSource）
 * - GET    /api/admin/share/items/:id            详情（含成员资源 edges）
 * - PUT    /api/admin/share/items/:id            编辑（409 = 同键冲突，展示后端 msg）
 * - POST   /api/admin/share/items/:id/status     显示/隐藏（0/1）
 * - POST   /api/admin/share/items/:id/merge-into/:targetId  合并（移交关联边并删除当前条目）
 * - DELETE /api/admin/share/items/:id            删除（同时删除全部关联边）
 * - DELETE /api/admin/share/items/:id/edges/:shareId        解绑边（条目无关联时一并删除条目）
 */

import { defineComponent, ref, computed, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Tag, message } from '@pkg/ui'
import { useModal, useSearchTable, useTableAction, formatDate } from '@pkg/core'
import { useModalHost } from '@/composables/useModalHost'
import { tmdbImageUrl, commonDelete } from '@pkg/utils'
import { useShareAsyncJob } from '@/composables/useShareAsyncJob'
import { useRowSelection } from '@/composables/useRowSelection'
import { assertBatchLimit } from '@/composables/useConfirmAction'
import BatchSelection from '../components/BatchSelection'
import {
  adminDeleteShareItem,
  adminMergeShareItem,
  adminSetShareItemStatus,
  adminEnrichShareItems,
  adminItemLlmMatch,
  type ItemEnrichProgress,
  type ItemEnrichFinished,
  type ItemLlmMatchProgress,
  type ItemLlmMatchFinished,
  type ShareItemAdminRow
} from '@/api/share'
import type { RouteMeta } from '@/router/routeMeta'
import {
  ITEM_STATUS,
  ITEM_STATUS_TAG_LABEL,
  ITEM_STATUS_TAG_OPTIONS,
  ITEM_MATCH_STATUS_TAG_LABEL,
  ITEM_MATCH_STATUS_TAG_OPTIONS,
  KIND_TAG_LABEL,
  KIND_TAG_OPTIONS,
  ITEM_EXTERNAL_SOURCE_TAG_LABEL,
  SHARE_MODAL_WIDTH
} from '@/constants/share'
import { tagText, translateOptions } from '@/constants/share';
import ItemEditModal from './components/ItemEditModal'
import ItemEdgesModal from './components/ItemEdgesModal'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '条目管理',
  order: 20,
  requiresAuth: true,
  role: 'admin',
  // 数据列表页锁高：卡片锁到内容区视口，表格内部滚动（筛选/分页常驻），见 routeMeta.ts 说明
  fillHeight: true
}

export default defineComponent({
  name: 'AdminShareItems',
  setup() {
    // ---- 组合式 API / 窄屏适配（列显示与弹窗宽度按视口收敛）----
    const { t } = useI18n()
    const modalHost = useModalHost();
    // 移动端视口（标题列固定左侧 + 收窄用；matchMedia 监听横竖屏/拉窗切换）
    const mobileMq = window.matchMedia('(max-width: 768px)')
    const isMobileViewport = ref(mobileMq.matches)
    const handleMobileMqChange = (e: MediaQueryListEvent) => { isMobileViewport.value = e.matches }
    mobileMq.addEventListener('change', handleMobileMqChange)
    // 条目管理页未走 keepAlive，每次进出都会重新 setup；不移除监听会累积旧实例闭包
    onBeforeUnmount(() => mobileMq.removeEventListener('change', handleMobileMqChange))

    // ========== 显示/隐藏切换（调 status 接口后刷新；非破坏性操作无需二次确认） ==========
    // ---- 行操作：启停 / 删除 / 合并 / 编辑 / 查看关联边 ----
    const handleToggleStatus = async (record: ShareItemAdminRow) => {
      const next = record.status === ITEM_STATUS.SHOW ? ITEM_STATUS.HIDDEN : ITEM_STATUS.SHOW
      // 成功/失败提示由 api 层 reqToast 统一处理（已显示/已隐藏）；失败返回 null，跳过刷新
      const res = await adminSetShareItemStatus(record.id, next)
      if (res) refresh()
    }

    // ========== 删除（二次确认走 commonDelete：高危防线 + 提示 + 刷新统一；同时删除全部资源关联边） ==========
    const handleRemove = (record: ShareItemAdminRow) => {
      commonDelete(
        {
          name: record.title,
          id: record.id,
          tip: t('shareAdmin.item.deleteTip'),
          // 传 '' 静默：成功提示由 api 层 reqToast 弹「条目已删除」，避免双重提示
          successMsg: '',
          customContent: (r: { name: string }) => (
            <>
              {t('shareAdmin.item.deleteContent', {
                name: r.name,
                count: record.versionCount,
              })}
            </>
          )
        },
        adminDeleteShareItem,
        refresh
      )
    }

    // ========== 合并（输入目标条目 ID + 危险确认文案；按钮放 content 内保证 loading 响应式） ==========
    const handleMerge = (record: ShareItemAdminRow) => {
      const targetId = ref('')
      const merging = ref(false)

      const submit = async (close: () => void) => {
        const tid = targetId.value.trim()
        if (!tid) {
          message.warning(t('shareAdmin.item.enterTargetId'))
          return
        }
        if (tid === record.id) {
          message.warning(t('shareAdmin.item.targetIsSelf'))
          return
        }
        merging.value = true
        try {
          const res = await adminMergeShareItem(record.id, tid)
          // 失败（目标不存在/409 同键冲突等）已由 api 层 reqToast toast 后端 msg：
          // 返回 null 时判空退出并保持弹窗打开，不再走 catch 展示（避免双弹）
          if (!res) return
          message.success(t('shareAdmin.item.mergeDone', { n: res.getData()?.movedEdges ?? 0 }))
          close()
          refresh()
        } finally {
          merging.value = false
        }
      }

      modalHost.open({
        title: t('shareAdmin.item.mergeTitle'),
        width: SHARE_MODAL_WIDTH.CONFIRM,
        // content 必须是渲染函数：受控 Input 更新 ref 后弹窗内容才会重渲染（见标签管理页 promptInput 注释）
        content: (close) => (
          <div class="admin-share-items-confirm">
            <p class="admin-share-items-confirm__line">
              {t('shareAdmin.item.mergeLead')}
            </p>
            <p class="admin-share-items-confirm__line">
              <span class="admin-share-items-confirm__label">{t('shareAdmin.item.mergeCurrent')}</span>
              <span>
                {record.title}（ID: {record.id}）
              </span>
            </p>
            <Input
              value={targetId.value}
              onUpdate:value={(v: string) => (targetId.value = v)}
              placeholder={t('shareAdmin.item.mergeTargetPh')}
              onPressEnter={() => submit(close)}
            />
            <p class="admin-share-items-confirm__warn">{t('shareAdmin.item.mergeWarn')}</p>
            <div class="admin-share-items-confirm__actions">
              <Button onClick={close}>{t('core.confirm.cancel')}</Button>
              <Button type="primary" danger loading={merging.value} onClick={() => submit(close)}>
                {t('shareAdmin.item.mergeOk')}
              </Button>
            </div>
          </div>
        )
      })
    }

    // ========== 编辑弹窗（保存成功后由子组件回调刷新并关闭） ==========
    const handleEdit = (record: ShareItemAdminRow) => {
      let modal: { close?: () => void } | null = null
      modal = useModal({
        title: t('shareAdmin.item.editTitle'),
        width: SHARE_MODAL_WIDTH.ITEM_EDIT,
        content: () => (
          <ItemEditModal
            item={record}
            onSuccess={() => {
              refresh()
              modal?.close?.()
            }}
            onClose={() => modal?.close?.()}
          />
        )
      })
    }

    // ========== 成员资源弹窗（详情 edges 表格；解绑后回调刷新列表） ==========
    const handleViewEdges = (record: ShareItemAdminRow) => {
      let modal: { close?: () => void } | null = null
      modal = useModal({
        title: t('shareAdmin.item.edgesTitle'),
        width: SHARE_MODAL_WIDTH.ITEM_EDGES,
        content: () => (
          <ItemEdgesModal
            item={record}
            onChanged={() => refresh()}
            onClose={() => modal?.close?.()}
          />
        ),
        actions: () => <Button onClick={() => modal?.close?.()}>{t('common.close')}</Button>
      })
    }

    // ========== 多选批量 TMDB 刮削（.docs/09-29/条目批量TMDB刮削需求.md） ==========
    // selectedRowKeys 引用外部 ref；rowSelection 在函数式 table() 内每次渲染调用
    // makeRowSelection() 取最新值（§17.3，与 list 页同源）
    // ---- 批量作业：选中行 + 信息补全 / LLM 匹配两条异步任务（useShareAsyncJob）----
    const { selectedRowKeys, makeRowSelection, clearSelection } = useRowSelection()

    const itemEnrichJob = useShareAsyncJob<ItemEnrichProgress, ItemEnrichFinished>({
      msgKey: 'admin-share-items-enrich',
      emptyMessage: t('shareAdmin.item.enrichEmpty'),
      runningLabel: t('shareAdmin.item.enrichRunning'),
      topicPrefix: 'share:item-enrich',
      // 单条 enrichByTitle 1-2s（TMDB 外网），缓存命中更快；估 2s/条 + 60s 缓冲
      estimateMsPerItem: 2_000,
      bufferMs: 60_000,
      start: () => adminEnrichShareItems(selectedRowKeys.value),
      formatProgress: (s, c, total) =>
        t('shareAdmin.item.enrichProgress', {
          current: c,
          total,
          enriched: s.enriched,
          notFound: s.notFound,
          skipped: s.skipped,
          failed: s.failed,
        }),
      formatDone: (s, total) =>
        t('shareAdmin.item.enrichDone', {
          total,
          enriched: s.enriched,
          notFound: s.notFound,
          skipped: s.skipped,
          failed: s.failed,
        }),
      onFinished: () => refresh()
    })

    const handleEnrichSelected = () => {
      const ids = selectedRowKeys.value
      if (!ids.length || !assertBatchLimit(ids, 500, t('shareAdmin.item.enrichVerb'))) return
      itemEnrichJob.run()
      clearSelection()
    }

    // ========== 多选 LLM 识别并匹配（2026-12-10，纠正标题 + TMDB 匹配 + 撞键合并） ==========
    // WS 复用 item-enrich topic（按 jobId 隔离），summary 形状独立；msgKey 与刮削区分避免串解析
    const itemLlmMatchJob = useShareAsyncJob<ItemLlmMatchProgress, ItemLlmMatchFinished>({
      msgKey: 'admin-share-items-llm-match',
      emptyMessage: t('shareAdmin.item.llmMatchEmpty'),
      runningLabel: t('shareAdmin.item.llmMatchRunning'),
      topicPrefix: 'share:item-enrich',
      // 单条 LLM + 两次 TMDB 请求，30s/条 + 60s 缓冲（与资源页重匹配同参）
      estimateMsPerItem: 30_000,
      bufferMs: 60_000,
      start: () => adminItemLlmMatch(selectedRowKeys.value),
      formatProgress: (s, c, total) =>
        t('shareAdmin.item.llmMatchProgress', {
          current: c,
          total,
          matched: s.matched,
          merged: s.merged,
          notFound: s.notFound,
          failed: s.failed,
        }),
      formatDone: (s, total) =>
        t('shareAdmin.item.llmMatchDone', {
          total,
          matched: s.matched,
          merged: s.merged,
          notFound: s.notFound,
          failed: s.failed,
        }),
      onFinished: () => refresh()
    })

    const handleLlmMatchSelected = () => {
      const ids = selectedRowKeys.value
      if (!ids.length || !assertBatchLimit(ids, 50, t('shareAdmin.item.llmMatchVerb'))) return
      itemLlmMatchJob.run()
      clearSelection()
    }

    // toolbar 渲染函数插槽（选中计数/按钮禁用态随 ref 响应更新）
    // ---- 工具栏渲染 / 表格装配（useSearchTable 列定义 + 批量操作列）----
    const renderToolbar = () => (
      <div class="admin-share-items-batch-bar">
        {selectedRowKeys.value.length > 0 && (
          <BatchSelection count={selectedRowKeys.value.length} onClear={clearSelection}>
            <Button disabled={itemEnrichJob.active.value || itemLlmMatchJob.active.value} onClick={handleEnrichSelected}>
              {t('shareAdmin.item.enrichBtn')}
            </Button>
            <Button type="primary" disabled={itemEnrichJob.active.value || itemLlmMatchJob.active.value} onClick={handleLlmMatchSelected}>
              {t('shareAdmin.item.llmMatchBtn')}
            </Button>
          </BatchSelection>
        )}
      </div>
    )

    // ========== 列表（useSearchTable） ==========
    // toolbar 用渲染函数插槽；useSearchTable 只把第二参 slots 透传给 SearchTable（_Table 函数组件不吃 v-slots）
    const { Table, refresh } = useSearchTable({
      key: 'admin-share-items',
      className: 'admin-share-items',
      requestURL: '/api/admin/share/items',
      // 函数式配置（useComputedValue）：label/占位随语言切换重算
      filter: () => ({
        list: [
          { key: 'keyword', label: t('shareAdmin.filter.keyword'), type: 'input', fixed: true, flex: 4, minWidth: 220 },
          {
            key: 'kind',
            label: t('shareAdmin.col.type'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: { options: translateOptions(KIND_TAG_OPTIONS, t), placeholder: t('perm.common.all') }
          },
          {
            key: 'matchStatus',
            label: t('shareAdmin.col.matchStatus'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: { options: translateOptions(ITEM_MATCH_STATUS_TAG_OPTIONS, t), placeholder: t('shareAdmin.filter.allStatus') }
          },
          {
            key: 'status',
            label: t('shareAdmin.col.status'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: { options: translateOptions(ITEM_STATUS_TAG_OPTIONS, t), placeholder: t('perm.common.all') }
          }
        ]
      }),
      onInterceptRequest: (params) => ({
        current: params.current,
        size: params.size,
        keyword: params.keyword || undefined,
        kind: params.kind || undefined,
        matchStatus: params.matchStatus || undefined,
        // 数字枚举显式转换（避免后端收到 '0' 字符串误判）
        status:
          params.status !== undefined && params.status !== null && params.status !== ''
            ? Number(params.status)
            : undefined
      }),
      table: () => ({
        rowSelection: makeRowSelection(),
        columns: [
          {
            dataIndex: 'posterPath',
            title: t('shareAdmin.col.poster'),
            width: 76,
            customRender: ({ record }: any) => {
              // posterPath 经后端图片代理（tmdbImageUrl）；完整 URL 原样返回
              const url = tmdbImageUrl(record.posterPath, 'w92')
              if (!url) {
                return <span class="admin-share-items-poster admin-share-items-poster--empty">{t('shareAdmin.item.none')}</span>
              }
              return <img class="admin-share-items-poster" src={url} alt={record.title} loading="lazy" />
            }
          },
          // 固定宽 + ellipsis：长标题截断悬停显示，title 挂 groupKey 便于排查合并目标；
          // 移动端横滚时标题固定左侧保持行上下文（2026-10-09 移动端展示优化）
          {
            dataIndex: 'title',
            title: t('shareAdmin.col.title'),
            width: isMobileViewport.value ? 150 : 260,
            fixed: isMobileViewport.value ? 'left' : undefined,
            ellipsis: true,
            customRender: ({ record }: any) => (
              <span class="admin-share-items-title" title={record.groupKey}>
                {record.title}
              </span>
            )
          },
          {
            dataIndex: 'kind',
            title: t('shareAdmin.col.type'),
            width: 90,
            customRender: ({ text }: any) => {
              const conf = KIND_TAG_LABEL[text as string]
              return conf ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag> : text || '-'
            }
          },
          {
            dataIndex: 'seasonNumber',
            title: t('shareAdmin.col.season'),
            width: 80,
            customRender: ({ text }: any) => (text > 0 ? t('shareAdmin.item.seasonN', { n: text }) : '-')
          },
          {
            dataIndex: 'externalSource',
            title: t('shareAdmin.col.externalSource'),
            width: 110,
            customRender: ({ text }: any) => {
              if (!text) return '-'
              const conf = ITEM_EXTERNAL_SOURCE_TAG_LABEL[text as string]
              return conf ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag> : text
            }
          },
          {
            dataIndex: 'matchStatus',
            title: t('shareAdmin.col.matchStatus'),
            width: 100,
            customRender: ({ record }: any) => {
              const conf = ITEM_MATCH_STATUS_TAG_LABEL[record.matchStatus as string]
              if (!conf) return record.matchStatus || '-'
              // hover 展示匹配置信度
              const tip =
                typeof record.matchConfidence === 'number'
                  ? t('shareAdmin.item.confidence', { n: record.matchConfidence })
                  : undefined
              return (
                <Tag color={conf.color} size="small" title={tip}>
                  {tagText(conf, t)}
                </Tag>
              )
            }
          },
          { dataIndex: 'versionCount', title: t('shareAdmin.col.versionCount'), width: 80 },
          {
            dataIndex: 'status',
            title: t('shareAdmin.col.status'),
            width: 80,
            customRender: ({ text }: any) => {
              const conf = ITEM_STATUS_TAG_LABEL[text as number]
              return conf ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag> : '-'
            }
          },
          {
            dataIndex: 'updatedAt',
            title: t('shareAdmin.col.updatedAt'),
            width: 160,
            customRender: ({ text }: any) => formatDate(text) || '-'
          },
          {
            dataIndex: 'actions',
            title: t('shareAdmin.col.actions'),
            width: 300,
            fixed: 'right',
            customRender: ({ record }: any) =>
              useTableAction({
                list: [
                  // TableAction.type 仅 'danger' 有意义（渲染判红），默认动作不传该字段
                  { title: t('perm.action.edit'), onClick: () => handleEdit(record) },
                  { title: t('shareAdmin.item.edges'), onClick: () => handleViewEdges(record) },
                  {
                    title: record.status === ITEM_STATUS.SHOW
                      ? t('shareAdmin.item.hide')
                      : t('shareAdmin.item.show'),
                    onClick: () => handleToggleStatus(record)
                  },
                  { title: t('shareAdmin.item.merge'), onClick: () => handleMerge(record) },
                  { title: t('perm.action.delete'), type: 'danger', onClick: () => handleRemove(record) }
                ]
              })
          }
        ]
      })
    }, { toolbar: renderToolbar })

    // toolbar 用渲染函数插槽（useSearchTable 只把第二参 slots 透传给 SearchTable）
    return () => <Table />
  }
})
