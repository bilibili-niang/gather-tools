/**
 * 文章管理页（后台，2026-10-13 博客功能）
 * 仅 editor/admin 角色可见（routeMeta.role → 菜单显隐 + 路由守卫）；列表只出本人文章（后端强制）
 */
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { DeleteOutlined, EditOutlined, PlusOutlined, SendOutlined, StopOutlined } from '@ant-design/icons-vue'
import { Button, Tag } from '@pkg/ui'
import { useSearchTable, useTableAction, formatDate } from '@pkg/core'
import { commonDelete } from '@pkg/utils'
import { useConfirmAction } from '@/composables/useConfirmAction'
import { deleteBlogArticle, toggleBlogArticleStatus } from '@/api/blog'
import type { BlogArticleSummary } from '@/api/blog'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '文章管理',
  order: 30,
  requiresAuth: true,
  role: ['editor', 'admin'],
  fillHeight: true
}

export default defineComponent({
  name: 'BlogManage',
  setup() {
    const { t } = useI18n()
    const router = useRouter()

    // ========== 发布/下架（api 层 toggleBlogArticleStatus：回读详情拿全文后全量 PUT，提示由 reqToast 按目标状态区分） ==========
    const togglePublish = async (record: BlogArticleSummary) => {
      const next: 0 | 1 = record.status === 1 ? 0 : 1
      const ok = await toggleBlogArticleStatus(record.id, next)
      // 失败 toast 已由 api 层统一提示；成功后才刷新列表
      if (ok) refresh()
    }

    // ========== 下架危险确认（下架后 C 端立即不可见）；发布为低危操作不加确认 ==========
    const confirmOffline = (record: BlogArticleSummary) => {
      useConfirmAction({
        title: t('blog.manage.offlineTitle'),
        content: () => <>{t('blog.manage.offlineBody', { name: record.title })}</>,
        confirmText: t('blog.manage.offlineOk'),
        danger: true,
        onConfirm: () => togglePublish(record)
      })
    }

    // ========== 删除（二次确认走 commonDelete：高危防线 + 提示 + 刷新统一） ==========
    const removeArticle = (record: BlogArticleSummary) => {
      commonDelete(
        {
          name: record.title,
          id: record.id,
          tip: t('blog.manage.deleteTip'),
          // 置空静默：api 层 deleteBlogArticle 已挂「文章已删除」成功提示，避免双重提示
          successMsg: '',
          customContent: (r: { name: string }) => (
            <>
              {t('blog.manage.deleteBody', { name: r.name })}
            </>
          )
        },
        deleteBlogArticle,
        refresh
      )
    }

    const { Table, refresh } = useSearchTable(
      {
        key: 'blog-manage',
        className: 'blog-manage',
        requestURL: '/api/blog/manage/articles',
        filter: {
          list: [
            { key: 'keyword', label: t('blog.manage.filterTitle'), type: 'input', fixed: true, flex: 4, minWidth: 220 },
            {
              key: 'status',
              label: t('blog.manage.filterStatus'),
              type: 'select',
              autoSearchOnChange: true,
              fixed: true,
              flex: 4,
              minWidth: 140,
              config: {
                options: [
                  { label: t('blog.manage.draft'), value: 0 },
                  { label: t('blog.manage.published'), value: 1 }
                ],
                placeholder: t('blog.manage.all')
              }
            }
          ]
        },
        onInterceptRequest: (params) => ({
          current: params.current,
          size: params.size,
          keyword: params.keyword || undefined,
          status:
            params.status !== undefined && params.status !== null && params.status !== ''
              ? Number(params.status)
              : undefined
        }),
        table: () => ({
          columns: [
            {
              dataIndex: 'title',
              title: t('blog.manage.filterTitle'),
              minWidth: 220
            },
            {
              dataIndex: 'status',
              title: t('blog.manage.filterStatus'),
              width: 96,
              customRender: ({ record }: { record: BlogArticleSummary }) => (
                <Tag color={record.status === 1 ? 'primary' : 'default'}>
                  {record.status === 1 ? t('blog.manage.published') : t('blog.manage.draft')}
                </Tag>
              )
            },
            {
              dataIndex: 'readCount',
              title: t('blog.manage.colReads'),
              width: 90
            },
            {
              dataIndex: 'publishedAt',
              title: t('blog.manage.colPublishedAt'),
              width: 160,
              customRender: ({ record }: { record: BlogArticleSummary }) =>
                record.publishedAt ? formatDate(record.publishedAt, 'YYYY-MM-DD HH:mm') : '-'
            },
            {
              dataIndex: 'updatedAt',
              title: t('blog.manage.colUpdatedAt'),
              width: 160,
              customRender: ({ record }: { record: BlogArticleSummary }) => formatDate(record.updatedAt, 'YYYY-MM-DD HH:mm')
            },
            {
              title: t('blog.manage.colActions'),
              width: 190,
              fixed: 'right',
              customRender: ({ record }: { record: BlogArticleSummary }) =>
                useTableAction({
                  list: [
                    {
                      title: t('blog.manage.actionEdit'),
                      icon: <EditOutlined />,
                      onClick: () => router.push(`/blog/edit?id=${record.id}`)
                    },
                    record.status === 1
                      ? {
                          title: t('blog.manage.offlineOk'),
                          icon: <StopOutlined />,
                          type: 'danger',
                          onClick: () => confirmOffline(record)
                        }
                      : {
                          title: t('blog.manage.actionPublish'),
                          icon: <SendOutlined />,
                          onClick: () => togglePublish(record)
                        },
                    {
                      title: t('blog.manage.actionDelete'),
                      icon: <DeleteOutlined />,
                      type: 'danger',
                      onClick: () => removeArticle(record)
                    }
                  ]
                })
            }
          ]
        })
      },
      {
        toolbar: () => (
          <div class="blog-manage__toolbar">
            <Button type="primary" icon={<PlusOutlined />} onClick={() => router.push('/blog/edit')}>
              {t('blog.manage.newArticle')}
            </Button>
          </div>
        )
      }
    )

    return () => <Table />
  }
})
