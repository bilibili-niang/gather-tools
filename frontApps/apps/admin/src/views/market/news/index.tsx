/**
 * 市场情报新闻页（需求 §6 / 附录 C.9 #3）
 *
 * 全局新闻流 + 源过滤；标题链接原文；同条多源出现（multiSourceConfirmed）打「多源」徽标
 * （研判阶段该类新闻加权，§10 多源加权）。
 * 2026-11-16 审查修复 #2b：去掉方向 Tab——direction 是「首见来源」竞态产物
 * （DB 实证 97% 落 pan_market），方向过滤名存实亡；接口 direction 保留为可选兼容参数。
 *
 * 列表走 useSearchTable 标准封装（.docs/11-12/代码审查问题修复需求.md P1）：
 * 来源是页面外部筛选，经 onInterceptRequest 闭包注入请求参数；
 * 筛选变化置 resetPage，下一次请求由拦截器改写 current=1（组件内部分页
 * 会被响应体 current 回写归一，见 search-table/index.tsx 数据回填段）。
 */
import { defineComponent, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Select, Tag } from '@pkg/ui'
import { formatDate, useSearchTable } from '@pkg/core'
import { SOURCE_NAME_META, sourceName } from '@/constants/market'
import type { MarketNewsRow } from '@/api/market'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '市场新闻',
  order: 40,
  requiresAuth: true,
  role: 'admin',
  fillHeight: true
}

export default defineComponent({
  name: 'MarketNews',
  setup() {
    // ---- 列表状态：来源筛选 + 分页重置标记（useSearchTable）----
    const { t } = useI18n();
    const sourceFilter = ref<string>('')
    /** 来源变化后下一次请求回第一页（onInterceptRequest 消费后复位） */
    let resetPage = false

    const { Table, refresh } = useSearchTable({
      key: 'market-news-list',
      requestURL: '/api/market/news',
      onInterceptRequest: (params) => {
        const current = resetPage ? 1 : params.current
        resetPage = false
        return {
          ...params,
          source: sourceFilter.value || undefined,
          current
        }
      },
      table: () => ({
        columns: [
          {
            dataIndex: 'publishedAt',
            title: t('market.ui.col.time'),
            width: 160,
            customRender: ({ text }: { text: string }) => formatDate(text, 'YYYY-MM-DD HH:mm') || '-'
          },
          {
            dataIndex: 'title',
            title: t('market.ui.col.title'),
            minWidth: 260,
            customRender: ({ record }: { record: MarketNewsRow }) =>
              record.url ? (
                <a class="ice-market-news__link" href={record.url} target="_blank" rel="noreferrer">
                  {record.title}
                </a>
              ) : (
                <span class="ice-market-news__title">{record.title}</span>
              )
          },
          {
            dataIndex: 'summary',
            title: t('market.ui.col.summary'),
            minWidth: 220,
            customRender: ({ text }: { text: string }) => (
              <span class="ice-market-news__summary">{text || '-'}</span>
            )
          },
          {
            dataIndex: 'source',
            title: t('market.ui.col.source'),
            width: 110,
            customRender: ({ text }: { text: string }) => <Tag>{sourceName(text, t)}</Tag>
          },
          {
            dataIndex: 'multiSourceConfirmed',
            title: t('market.ui.multiSource'),
            width: 100,
            customRender: ({ record }: { record: MarketNewsRow }) =>
              record.multiSourceConfirmed ? <Tag color="red">{t("market.detail.events.multiSource")}</Tag> : '-'
          }
        ]
      })
    })

    // ---- 交互：来源筛选切换（重置页码）+ 主渲染 ----
    const handleSourceChange = (value: string) => {
      sourceFilter.value = value
      resetPage = true
      refresh()
    }

    return () => (
      <div class="ice-market-news">
        <div class="ice-market-news__bar">
          <Select
            class="ice-market-news__source"
            value={sourceFilter.value || undefined}
            placeholder={t("market.ui.allSources")}
            allowClear
            onChange={(v: string) => handleSourceChange(v ?? '')}
            options={[
              { value: '', label: t('market.ui.allSources') },
              ...Object.keys(SOURCE_NAME_META).map(k => ({ value: k, label: sourceName(k, t) }))
            ]}
          />
        </div>
        <Table />
      </div>
    )
  }
})
