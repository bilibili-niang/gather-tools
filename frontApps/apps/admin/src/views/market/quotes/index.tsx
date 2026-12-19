/**
 * 行情页（需求 §6 / 附录 C.9 #1——表格主体版）
 *
 * 方向 Tab × 源过滤 + 区间行情列表（红涨绿跌）+ 跨源对比表（components/SourceCompare）。
 * QuoteChart/CalendarHeatmap 图表挂载待 echarts 依赖解阻后补（C.7b/C.9b，变更清单 §五）。
 *
 * 列表走 useSearchTable 标准封装（.docs/11-12/代码审查问题修复需求.md P2）：
 * 方向/来源是页面外部筛选，经 onInterceptRequest 闭包注入；Tab/筛选变化置 resetPage
 * 回第一页（组件内部分页会被响应体 current 回写归一）。图表与跨源对比消费
 * 返回的 dataRef（每次请求成功后由 SearchTable 写入当前页数据）。
 */
import { defineComponent, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { DatePicker, Select, Tabs, TabPane, Tag } from '@pkg/ui'
import { useSearchTable } from '@pkg/core'
import { MARKET_DIRECTIONS, MARKET_DIRECTION_KEY, SOURCE_NAME_META, changeText, sourceName } from '@/constants/market'
import type { MarketQuoteRow } from '@/api/market'
import type { RouteMeta } from '@/router/routeMeta'
import SourceCompare from './components/SourceCompare'
import QuoteChart from './components/QuoteChart'
import CalendarHeatmap from './components/CalendarHeatmap'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '行情图表',
  order: 20,
  requiresAuth: true,
  role: 'admin'
}

export default defineComponent({
  name: 'MarketQuotes',
  setup() {
    // ---- 状态：方向 / 源 / 日期筛选 + 翻页复位标志 ----
    const { t } = useI18n();
    const activeKey = ref<string>(MARKET_DIRECTIONS[0].key)
    const sourceFilter = ref<string>('')
    // 2026-11-16 审查修复 #8：接口本就支持 dateFrom/dateTo 但 UI 无入口——
    // 补起/止日期筛选（表格与图表共用 dataRef 同步生效）
    const dateFrom = ref<string>('')
    const dateTo = ref<string>('')
    /** Tab/来源/日期变化后下一次请求回第一页（onInterceptRequest 消费后复位） */
    let resetPage = false

    // ---- 列表：方向/源/日期闭包注入 + 列定义，dataRef 供图表与跨源对比消费 ----
    const { Table, refresh, dataRef } = useSearchTable({
      key: 'market-quotes-list',
      requestURL: '/api/market/quote/daily',
      pageSize: 50,
      onInterceptRequest: (params) => {
        const current = resetPage ? 1 : params.current
        resetPage = false
        return {
          ...params,
          direction: activeKey.value,
          source: sourceFilter.value || undefined,
          dateFrom: dateFrom.value || undefined,
          dateTo: dateTo.value || undefined,
          current
        }
      },
      table: () => ({
        rowKey: 'id',
        scroll: { x: 1130 },
        columns: [
          { dataIndex: 'tradeDate', title: t('market.ui.col.date'), width: 110 },
          {
            dataIndex: 'symbol',
            title: t('market.ui.col.symbol'),
            width: 110,
            customRender: ({ text }: { text: string }) => <span class="ice-market-quotes__symbol">{text}</span>
          },
          {
            dataIndex: 'symbolName',
            title: t('market.ui.col.name'),
            minWidth: 140,
            customRender: ({ text }: { text: string }) => text || '-'
          },
          {
            dataIndex: 'close',
            title: t('market.ui.col.closeChange'),
            width: 150,
            align: 'right',
            customRender: ({ record }: { record: MarketQuoteRow }) => (
              <span class="ice-market-quotes__close">
                <span class="ice-market-quotes__close-num">
                  {record.close === null ? '-' : Number(record.close).toFixed(4)}
                </span>
                <span
                  class="ice-market-quotes__change"
                  data-change={record.changePct !== null && record.changePct > 0 ? 'up' : record.changePct !== null && record.changePct < 0 ? 'down' : 'flat'}
                >
                  {changeText(record.changePct)}
                </span>
              </span>
            )
          },
          {
            dataIndex: 'open',
            title: t('market.ui.col.open'),
            width: 90,
            align: 'right',
            customRender: ({ text }: { text: number | null }) => (text === null ? '-' : Number(text).toFixed(4))
          },
          {
            dataIndex: 'high',
            title: t('market.ui.col.high'),
            width: 90,
            align: 'right',
            customRender: ({ text }: { text: number | null }) => (text === null ? '-' : Number(text).toFixed(4))
          },
          {
            dataIndex: 'low',
            title: t('market.ui.col.low'),
            width: 90,
            align: 'right',
            customRender: ({ text }: { text: number | null }) => (text === null ? '-' : Number(text).toFixed(4))
          },
          {
            dataIndex: 'volume',
            title: t('market.ui.col.volume'),
            width: 110,
            align: 'right',
            customRender: ({ text }: { text: number | null }) =>
              text === null ? '-' : Number(text).toLocaleString('zh-CN')
          },
          {
            dataIndex: 'turnover',
            title: t('market.ui.col.turnover'),
            width: 120,
            align: 'right',
            customRender: ({ text }: { text: number | null }) =>
              text === null ? '-' : t('market.ui.yi', { v: (Number(text) / 1e8).toFixed(2) })
          },
          {
            dataIndex: 'source',
            title: t('market.ui.col.source'),
            width: 100,
            customRender: ({ text }: { text: string }) => <Tag>{sourceName(text, t)}</Tag>
          }
        ]
      })
    })

    // ---- 交互：方向/源/日期变化 → 复位首页并刷新 ----
    const handleTabChange = (key: string) => {
      activeKey.value = key
      sourceFilter.value = ''
      resetPage = true
      refresh()
    }

    const handleSourceChange = (value: string) => {
      sourceFilter.value = value
      resetPage = true
      refresh()
    }

    const handleDateChange = (which: 'from' | 'to') => (v: string) => {
      if (which === 'from') dateFrom.value = v ?? ''
      else dateTo.value = v ?? ''
      resetPage = true
      refresh()
    }

    // ---- 主渲染：方向 Tab / 筛选条 / 图表（全景池除外）/ 表格 / 跨源对比 ----
    return () => (
      <div class="ice-market-quotes">
        <Tabs v-model:activeKey={activeKey.value} onChange={handleTabChange}>
          {MARKET_DIRECTIONS.map(d => (
            <TabPane key={d.key} tab={t(MARKET_DIRECTION_KEY[d.key] ?? d.label)} />
          ))}
        </Tabs>
        <div class="ice-market-quotes__bar">
          <Select
            class="ice-market-quotes__source"
            value={sourceFilter.value || undefined}
            placeholder={t("market.ui.allSources")}
            allowClear
            onChange={(v: string) => handleSourceChange(v ?? '')}
            options={[
              { value: '', label: t('market.ui.allSources') },
              ...Object.keys(SOURCE_NAME_META).map(k => ({ value: k, label: sourceName(k, t) }))
            ]}
          />
          <DatePicker
            class="ice-market-quotes__date"
            value={dateFrom.value || undefined}
            valueFormat="YYYY-MM-DD"
            placeholder={t("market.ui.startDate")}
            allowClear
            onChange={handleDateChange('from')}
          />
          <DatePicker
            class="ice-market-quotes__date"
            value={dateTo.value || undefined}
            valueFormat="YYYY-MM-DD"
            placeholder={t("market.ui.endDate")}
            allowClear
            onChange={handleDateChange('to')}
          />
        </div>

        {activeKey.value === 'pan_market' ? (
          /* #8：全景池 500 标的单页是横截面、不成线——分线/热力图不适用，诚实说明替代 */
          <div class="ice-market-quotes__chart-note">
            {t("market.detail.events.quotes.chartNote")}
            {t("market.detail.events.quotes.chartNote2")}
          </div>
        ) : (
          dataRef.value.length > 0 && (
            <div class="ice-market-quotes__charts">
              <div class="ice-market-quotes__chart-block">
                <div class="ice-market-quotes__chart-title">{t("market.detail.events.quotes.closeTrend")}</div>
                <div class="ice-market-quotes__chart-subtitle">{t("market.detail.events.quotes.closeTrendSub")}</div>
                <QuoteChart records={dataRef.value} />
              </div>
              <div class="ice-market-quotes__chart-block">
                <div class="ice-market-quotes__chart-title">{t("market.detail.events.quotes.calendarHeat")}</div>
                <div class="ice-market-quotes__chart-subtitle">{t("market.detail.events.quotes.calendarHeatSub")}</div>
                <CalendarHeatmap records={dataRef.value} />
              </div>
            </div>
          )
        )}

        <Table />

        {!sourceFilter.value && (
          <div class="ice-market-quotes__compare">
            <div class="ice-market-quotes__compare-title">{t("market.detail.events.quotes.crossSource")}</div>
            <div class="ice-market-quotes__compare-subtitle">{t("market.detail.events.quotes.crossSourceSub")}</div>
            <SourceCompare records={dataRef.value} />
          </div>
        )}
      </div>
    )
  }
})
