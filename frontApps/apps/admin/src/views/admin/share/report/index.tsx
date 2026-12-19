/**
 * Admin Share Report List - 后台侵权投诉列表
 *
 * C 端提交的网盘资源侵权投诉在此查看与处理（标记已处理/已忽略）。
 * 遵循 useSearchTable 惯例（requestURL 直连，onInterceptRequest 转换参数）。
 * 2026-10-10 增加多选批量处理（已处理/已忽略）——举报堆积时免逐条点。
 */

import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Tag, message } from '@pkg/ui'
import { useSearchTable, useTableAction, formatDate } from '@pkg/core'
import { useConfirmAction, assertBatchLimit } from '@/composables/useConfirmAction'
import {
  adminHandleShareReport,
  adminBatchHandleShareReport,
  type ShareReportItem
} from '@/api/share'
import type { RouteMeta } from '@/router/routeMeta'
import { useRowSelection } from '@/composables/useRowSelection'
import BatchSelection from '../components/BatchSelection'
import { REPORT_STATUS_LABEL, REPORT_STATUS_TAG_CONFIG, REPORT_STATUS_TAG_OPTIONS, tagText, translateOptions } from '@/constants/share'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '侵权投诉',
  order: 60,
  requiresAuth: true,
  role: 'admin',
  fillHeight: true
}

/** 批量单次上限（与资源列表批量操作同口径） */
const BATCH_LIMIT = 500

export default defineComponent({
  name: 'AdminShareReportList',
  setup() {
    // ---- 组合式 API / 举报状态选项与选中行 ----
    const { t } = useI18n()
    const statusOptions = REPORT_STATUS_TAG_OPTIONS

    // 多选批量处理：selectedRowKeys 引用外部 ref；rowSelection 在函数式 table() 内
    // 每次渲染重建取最新值（§17.3，与资源列表/条目管理同模式）
    const { selectedRowKeys, makeRowSelection, clearSelection } = useRowSelection()

    // 批量处理：status 1=已处理 / 2=已忽略（批量统一附注选填；同态/不存在后端自动跳过）
    // ---- 处理操作：批量/单条处理弹窗（targetStatus 1=采纳 2=驳回）----
    const openBatchHandleModal = (targetStatus: 1 | 2) => {
      const ids = selectedRowKeys.value
      if (!ids.length) {
        message.warning(t('shareAdmin.report.pickHandle'))
        return
      }
      if (!assertBatchLimit(ids, BATCH_LIMIT, t('shareAdmin.verb.action'))) return
      const label = targetStatus === 1
        ? t('shareAdmin.report.done')
        : t('shareAdmin.report.ignore')
      const note = ref('')
      // useConfirmAction：危险确认弹窗统一（与 share/list 批量操作同款；失败提示由 api 层 reqToast 处理）
      useConfirmAction({
        title: t('shareAdmin.report.batchTitle', { action: label }),
        width: 480,
        rootClassName: 'share-report-handle-modal',
        contentClassName: 'share-report-handle',
        content: () => (
          <>
            <p class="share-report-handle__reason">
              {t('shareAdmin.report.batchContent', { n: ids.length, action: label })}
            </p>
            <textarea
              class="share-report-handle__note"
              value={note.value}
              onInput={(e: any) => (note.value = e.target.value)}
              rows={3}
              maxlength={255}
              placeholder={targetStatus === 1 ? t('shareAdmin.report.phBatchDone') : t('shareAdmin.report.phBatchIgnore')}
            />
          </>
        ),
        confirmText: t('shareAdmin.report.confirmAction', { action: label }),
        onConfirm: async () => {
          const res = await adminBatchHandleShareReport({ ids, status: targetStatus, handleNote: note.value })
          if (res?.isSuccess()) {
            message.success(t('shareAdmin.report.batchDone', {
              action: label,
              handled: res.getData()?.handled ?? 0,
              skipped: res.getData()?.skipped ?? 0,
            }))
          }
          refresh()
          clearSelection()
        }
      })
    }

    // 处理弹窗：填备注 → 提交（已处理=1 / 已忽略=2）
    const openHandleModal = (record: ShareReportItem, targetStatus: 1 | 2) => {
      const note = ref('')
      useConfirmAction({
        title: targetStatus === 1
          ? t('shareAdmin.report.markDone')
          : t('shareAdmin.report.markIgnore'),
        width: 480,
        rootClassName: 'share-report-handle-modal',
        contentClassName: 'share-report-handle',
        content: () => (
          <>
            <p class="share-report-handle__reason" title={record.reason}>{record.reason}</p>
            <textarea
              class="share-report-handle__note"
              value={note.value}
              onInput={(e: any) => (note.value = e.target.value)}
              rows={3}
              maxlength={255}
              placeholder={targetStatus === 1 ? t('shareAdmin.report.phDone') : t('shareAdmin.report.phIgnore')}
            />
          </>
        ),
        confirmText: targetStatus === 1
          ? t('shareAdmin.report.confirmDone')
          : t('shareAdmin.report.confirmIgnore'),
        onConfirm: async () => {
          // 成功/失败提示由 api 层 reqToast 统一处理（successMsg「处理成功」）
          await adminHandleShareReport({ id: record.id, status: targetStatus, handleNote: note.value })
          refresh()
        }
      })
    }

    // 批量工具条（函数式插槽：选中计数随 ref 响应更新）
    // ---- 工具栏渲染 / 表格装配（useSearchTable）----
    const renderToolbar = () => (
      <div class="share-report-batch-bar">
        {selectedRowKeys.value.length > 0 && (
          <BatchSelection count={selectedRowKeys.value.length} onClear={clearSelection}>
            <Button type="primary" onClick={() => openBatchHandleModal(1)}>
              {t('shareAdmin.report.batchDoneBtn')}
            </Button>
            <Button onClick={() => openBatchHandleModal(2)}>
              {t('shareAdmin.report.batchIgnoreBtn')}
            </Button>
          </BatchSelection>
        )}
      </div>
    )

    const { Table, refresh } = useSearchTable({
      key: 'admin-share-report-list',
      className: 'admin-share-report-list',
      requestURL: '/api/share/report/list',
      // 函数式配置（useComputedValue）：label/占位随语言切换重算
      filter: () => ({
        list: [
          { key: 'keyword', label: t('shareAdmin.col.keyword'), type: 'input', fixed: true, flex: 4, minWidth: 220 },
          {
            key: 'status',
            label: t('shareAdmin.col.handleStatus'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: { options: translateOptions(REPORT_STATUS_TAG_OPTIONS, t), placeholder: t('perm.common.all') }
          }
        ]
      }),
      onInterceptRequest: (params) => ({
        current: params.current,
        size: params.size,
        keyword: params.keyword,
        status:
          params.status !== undefined && params.status !== null && params.status !== '' && params.status !== 'all'
            ? Number(params.status)
            : undefined
      }),
      table: () => ({
        rowSelection: makeRowSelection(),
        columns: [
          {
            dataIndex: 'createdAt',
            title: t('shareAdmin.col.reportTime'),
            width: 170,
            customRender: ({ text }: any) => formatDate(text) || '-'
          },
          {
            dataIndex: 'reason',
            title: t('shareAdmin.col.reportDesc'),
            width: 320,
            ellipsis: true
          },
          {
            dataIndex: 'contact',
            title: t('shareAdmin.col.contact'),
            width: 160,
            ellipsis: true,
            customRender: ({ text }: any) => text || '-'
          },
          {
            dataIndex: 'status',
            title: t('shareAdmin.col.handleStatus'),
            width: 100,
            customRender: ({ text }: any) => {
              const conf = REPORT_STATUS_TAG_CONFIG[Number(text)]
              return conf
                ? <Tag color={conf.color} size="small">{tagText(conf, t)}</Tag>
                : REPORT_STATUS_LABEL[Number(text)] || '-'
            }
          },
          {
            dataIndex: 'handleNote',
            title: t('shareAdmin.col.handleNote'),
            width: 200,
            ellipsis: true,
            customRender: ({ text }: any) => text || '-'
          },
          {
            dataIndex: 'action',
            title: t('shareAdmin.col.actions'),
            width: 160,
            fixed: 'right',
            customRender: ({ record }: any) =>
              useTableAction({
                // TableAction 消费 title（非 label）；「忽略」为驳回投诉的破坏性操作标 danger（先例：cron 停止/条目删除）
                list:
                  Number(record.status) === 0
                    ? [
                        { title: t('shareAdmin.report.done'), onClick: () => openHandleModal(record, 1) },
                        { title: t('shareAdmin.report.ignore'), type: 'danger', onClick: () => openHandleModal(record, 2) }
                      ]
                    : [{ title: t('shareAdmin.report.reprocess'), onClick: () => openHandleModal(record, 1) }]
              })
          }
        ]
      })
    }, { toolbar: renderToolbar })

    return () => <Table />
  },
})
