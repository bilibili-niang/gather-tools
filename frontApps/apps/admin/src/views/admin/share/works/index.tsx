/**
 * Admin Share Works - 作品管理（share_work 一行一部作品）
 *
 * 管理后台作品维度视图：一部作品一行，可编辑标题/类型/显示状态，支持表头排序。
 * 与条目管理（items，share_item 条目粒度）和资源管理（list，share 资源粒度）区分：
 * 本页是 C 端作品聚合卡同源的管理视图，用于核对「最新收录」排序与修正作品信息。
 *
 * 后端契约：
 * - GET /api/admin/share/works   列表（keyword/kind/status + sortField/sortOrder，全量含隐藏）
 * - GET /api/admin/share/works/:id  详情（含成员条目概要）
 * - PUT /api/admin/share/works/:id  编辑（title/kind/status；canonicalKey 只读）
 *
 * 时间字段双语义：createdAt=作品实体创建时间（回填统一值）；
 * latestItemCreatedAt=组内成员最新收录（与 C 端「最新收录」排序同口径，供核对）。
 *
 * 范式照抄 views/admin/share/items（useSearchTable + useModal + routeMeta.fillHeight）。
 */

import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Tag, message } from '@pkg/ui'
import { useModal, useSearchTable, useTableAction, formatDate } from '@pkg/core'
import {
  adminListWorks,
  adminSetWorkStatus,
  type ShareWorkAdminRow
} from '@/api/share'
import type { RouteMeta } from '@/router/routeMeta'
import {
  KIND_TAG_LABEL,
  KIND_TAG_OPTIONS,
  SHARE_MODAL_WIDTH,
  tagText,
  translateOptions
} from '@/constants/share'
import WorkEditModal from './components/WorkEditModal'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '作品管理',
  order: 19,
  requiresAuth: true,
  role: 'admin',
  fillHeight: true
}

/** SearchTable 排序产出 snake_case（如 latest_item_created_at），此处还原为后端 camelCase 白名单 */
const SORT_FIELD_MAP: Record<string, string> = {
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  title: 'title',
  kind: 'kind',
  status: 'status',
  item_count: 'itemCount',
  latest_item_created_at: 'latestItemCreatedAt'
}

const camelOf = (key: string | undefined): string | undefined => {
  if (!key) return undefined
  return SORT_FIELD_MAP[key] ?? key
}

export default defineComponent({
  name: 'AdminShareWorks',
  setup() {
    const { t } = useI18n()

    // ========== 显示/隐藏切换（PUT status 后刷新；非破坏性无需二次确认） ==========
    const handleToggleStatus = async (record: ShareWorkAdminRow) => {
      const next = record.status === 0 ? 1 : 0
      const res = await adminSetWorkStatus(record.id, next)
      if (res) refresh()
    }

    // ========== 编辑弹窗（保存成功后回调刷新并关闭） ==========
    const handleEdit = (record: ShareWorkAdminRow) => {
      let modal: { close?: () => void } | null = null
      modal = useModal({
        title: t('shareAdmin.work.editTitle'),
        width: SHARE_MODAL_WIDTH.ITEM_EDIT,
        content: () => (
          <WorkEditModal
            work={record}
            onSuccess={() => { refresh(); modal?.close?.() }}
            onClose={() => modal?.close?.()}
          />
        )
      })
    }

    // ========== 列表 ==========
    const { Table, refresh } = useSearchTable({
      key: 'admin-share-works',
      className: 'admin-share-works',
      requestURL: '/api/admin/share/works',
      defaultDescs: 'createdAt',
      pageSizeOptions: [20, 50, 100],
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
            key: 'status',
            label: t('shareAdmin.col.status'),
            type: 'select',
            autoSearchOnChange: true,
            fixed: true,
            flex: 4,
            minWidth: 150,
            config: {
              options: [
                { label: t('shareAdmin.work.statusShow'), value: 0 },
                { label: t('shareAdmin.work.statusHidden'), value: 1 }
              ],
              placeholder: t('perm.common.all')
            }
          }
        ]
      }),
      onInterceptRequest: (params) => {
        // SearchTable 产出 ascs/descs（二选一）；转后端 sortField/sortOrder
        const ascKey = camelOf(params.ascs)
        const descKey = camelOf(params.descs)
        const sortField = ascKey ?? descKey
        return {
          current: params.current,
          size: params.size,
          keyword: params.keyword || undefined,
          kind: params.kind || undefined,
          status:
            params.status !== undefined && params.status !== null && params.status !== ''
              ? Number(params.status)
              : undefined,
          sortField,
          sortOrder: sortField ? (ascKey ? 'asc' : 'desc') : undefined
        }
      },
      table: () => ({
        columns: [
          {
            dataIndex: 'id',
            title: t('shareAdmin.work.fieldId'),
            width: 140,
            ellipsis: true,
            customRender: ({ record }: any) => (
              <span class="admin-share-works-id" title={record.id}>{String(record.id).slice(0, 8)}…</span>
            )
          },
          {
            dataIndex: 'title',
            title: t('shareAdmin.col.title'),
            width: 260,
            ellipsis: true,
            sorter: true,
            customRender: ({ record }: any) => (
              <span class="admin-share-works-title" title={record.title}>{record.title}</span>
            )
          },
          {
            dataIndex: 'kind',
            title: t('shareAdmin.col.type'),
            width: 100,
            sorter: true,
            customRender: ({ record }: any) => (
              <Tag color="blue">{tagText(KIND_TAG_LABEL[record.kind], t)}</Tag>
            )
          },
          {
            dataIndex: 'itemCount',
            title: t('shareAdmin.work.colItemCount'),
            width: 110,
            sorter: true,
            customRender: ({ record }: any) => <span>{record.itemCount ?? 0}</span>
          },
          {
            dataIndex: 'latestItemCreatedAt',
            title: t('shareAdmin.work.colLatestCollected'),
            width: 170,
            sorter: true,
            customRender: ({ record }: any) => (
              <span>{record.latestItemCreatedAt ? formatDate(record.latestItemCreatedAt) : '—'}</span>
            )
          },
          {
            dataIndex: 'createdAt',
            title: t('shareAdmin.work.colCreatedAt'),
            width: 170,
            sorter: true,
            customRender: ({ record }: any) => <span>{formatDate(record.createdAt)}</span>
          },
          {
            dataIndex: 'status',
            title: t('shareAdmin.col.status'),
            width: 90,
            sorter: true,
            customRender: ({ record }: any) => (
              <Tag color={record.status === 0 ? 'green' : 'red'}>
                {record.status === 0 ? t('shareAdmin.work.statusShow') : t('shareAdmin.work.statusHidden')}
              </Tag>
            )
          },
          {
            dataIndex: 'action',
            title: t('shareAdmin.col.actions'),
            width: 160,
            fixed: 'right',
            customRender: ({ record }: any) =>
              useTableAction({
                list: [
                  { title: t('shareAdmin.work.edit'), onClick: () => handleEdit(record) },
                  {
                    title: record.status === 0 ? t('shareAdmin.work.hide') : t('shareAdmin.work.show'),
                    onClick: () => void handleToggleStatus(record)
                  }
                ]
              })
          }
        ]
      })
    })

    return () => <Table />
  }
})
