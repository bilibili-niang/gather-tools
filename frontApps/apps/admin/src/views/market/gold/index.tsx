/**
 * 黄金行情页（黄金行情监听 M1，.docs/11-12/黄金行情监听需求.md）
 *
 * 布局：顶栏（交易日 + 手动抓取）+ useTabSearchTable 四标签
 * （当日快照 / 历史走势 / 阈值异动 / 黄金消息），替代早期四卡纵向堆叠。
 * - 快照走 dataSource 本地分页（接口无 total/size，页面已全量拉取）
 * - 异动/消息走 requestURL 标准分页（SearchTable 自己拉数 + 分页器）
 * - 走势为自定义面板 VNode（Select + 图表），tab 标题经 withTabTitle 挂载
 * 「刷新行情」/ WS market:gold 推送后：loadQuotes 内刷快照表，
 * refreshListTabs 按 tableKey 外部刷新异动/消息（useSearchTableRefresh）。
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, type VNode } from 'vue'
import { bridgeT } from "@pkg/utils";
import { Button, Segmented, Select, Tag, message } from '@pkg/ui'
import { formatDate, useSearchTableRefresh, useTabSearchTable } from '@pkg/core'
import { sourceName } from '@/constants/market'
import {
  fetchGoldQuotes,
  fetchGoldSources,
  fetchGoldBars,
  pullGoldQuotes,
  type GoldQuoteRow,
  type GoldAlertRow,
  type GoldNewsRow,
  type GoldGranularity,
  type GoldBarRow
} from '@/api/market'
import type { RouteMeta } from '@/router/routeMeta'
import GoldTrendChart, { type GoldTrendPoint } from './components/GoldTrendChart'
import { realtimeClient } from '@/services/realtimeClient'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '黄金行情',
  order: 25,
  requiresAuth: true,
  role: 'admin'
}

/** 新闻标题可能携带源站 HTML 标签（<b>/<br/> 等），展示前剥离。
 * 源数据按列长截断会留下末尾残缺标签（如 `</b` 缺 `>`），故两段处理：
 * 先剥完整标签，再剥字符串末尾的残缺标签；不匹配正文中的小于号（如 a < b）。 */
const stripHtml = (text: string): string =>
  text.replace(/<[^>]*>/g, '').replace(/<\/?[a-z][a-z0-9/-]*$/gi, '')

/**
 * useTabSearchTable 从 list 项自身的 .title 读标签文案（源码读取链 item.title 最优先）。
 * 挂在 VNode 对象自有属性上、不进 props——不会落成 DOM 原生 title（避免整块 hover 弹 tooltip）。
 */
const withTabTitle = (node: VNode, title: string): VNode => {
  ;(node as VNode & { title?: string }).title = title
  return node
}

export default defineComponent({
  name: 'MarketGold',
  setup() {
    // ---- 页面状态：行情 / 数据源 / 历史 K 线 / 趋势点 / 加载态 ----
    const quotes = ref<GoldQuoteRow[]>([])
    const tradeDate = ref<string | null>(null)
    const loading = ref(false)

    const sources = ref<Array<{ sourceType: string; sourceId: string; productName: string | null }>>([])
    const activeSource = ref<string>('AU9999')
    /** K 线序列（四档粒度统一走 bars 端点：day 全历史 / hour·min5 约 13 天 / minute 约 2 天） */
    const bars = ref<GoldBarRow[]>([])
    const granularity = ref<GoldGranularity>('day')
    const historyLoading = ref(false)

    // ---- 数据加载：行情 / 数据源 / 历史 K 线（loadAll 并行 + WS 订阅）----
    const loadQuotes = async () => {
      loading.value = true
      try {
        const res = await fetchGoldQuotes()
        const data = res?.getData()
        if (data) {
          quotes.value = data.records
          tradeDate.value = data.tradeDate
          // dataSource 本地模式由 SearchTable 自己切分，数据变了按 key 重读
          useSearchTableRefresh('market-gold-quotes')
        }
      } finally {
        loading.value = false
      }
    }

    const loadSources = async () => {
      const res = await fetchGoldSources()
      const data = res?.getData()
      if (data) {
        sources.value = data.records
        // 品种下拉默认选中 AU9999（主品种），不在清单时取首项
        if (!sources.value.some(s => s.sourceId === activeSource.value)) {
          activeSource.value = sources.value[0]?.sourceId ?? ''
        }
      }
    }

    const loadHistory = async () => {
      if (!activeSource.value) return
      historyLoading.value = true
      try {
        // 四档统一走 bars 端点；size=10000 保证 day 全历史（AU9999 已 5565 根）一次取全
        const res = await fetchGoldBars({ sourceId: activeSource.value, granularity: granularity.value, size: 10000 })
        const data = res?.getData()
        if (data) bars.value = data.records
        syncTrendPoints()
      } finally {
        historyLoading.value = false
      }
    }

    /** 统一图入参：barTime 为 ISO UTC 串，须经 formatDate（UTC+8 偏移实现）转北京墙钟再进图，
     * 否则轴标签显示成 UTC 时间；day 取到日（源行 00:00 起点），细粒度取到分 */
    const trendPoints = ref<GoldTrendPoint[]>([])
    const syncTrendPoints = () => {
      const fmt = granularity.value === 'day' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm'
      trendPoints.value = bars.value.map(b => ({ time: formatDate(b.barTime, fmt), value: b.close }))
    }

    /** 异动/消息由 SearchTable 经 requestURL 自拉，这里只在推送/抓取后按 key 触发重拉 */
    const refreshListTabs = () => {
      useSearchTableRefresh('market-gold-alerts')
      useSearchTableRefresh('market-gold-news')
    }

    const loadAll = () => Promise.all([loadQuotes(), loadSources(), loadHistory()])
    onMounted(() => void loadAll())

    // T1-8 页内实时：goldPull 节点抓取/告警完成即刷新（WS 无重放，退订靠 onBeforeUnmount）
    let unsubGold: (() => void) | null = null
    onMounted(() => {
      unsubGold = realtimeClient.subscribe('market:gold', () => {
        void loadAll()
        refreshListTabs()
      })
    })
    onBeforeUnmount(() => {
      unsubGold?.()
      unsubGold = null
    })

    // ---- 交互：数据源/粒度切换 + 手动拉取（带防重入 pulling 锁）----
    const handleSourceChange = (v: string) => {
      activeSource.value = v
      void loadHistory()
    }

    const handleGranularityChange = (v: string) => {
      granularity.value = v as GoldGranularity
      void loadHistory()
    }

    /** 粒度提示（降级/深度限制须明示——与 F10 降级禁静默同一纪律）。
     * 期货品种（sourceType=sinaFutures）深度口径不同：hour 约 5 个月（新浪期货）、无 minute 档；
     * 日线深度按品种：沪金主连 2008 年起 / 沪银主连 2012 年起（2026-11-18 生产实测）。 */
    const isFuturesSource = () => sources.value.find(s => s.sourceId === activeSource.value)?.sourceType === 'sinaFutures'
    const granularityHint = () => {
      if (isFuturesSource()) {
        if (granularity.value === 'day') return activeSource.value === 'AG0' ? bridgeT("market.detail.events.gold.hintFuturesDayAG0") : bridgeT("market.detail.events.gold.hintFuturesDay")
        if (granularity.value === 'hour') return bridgeT('market.detail.events.gold.hintFuturesHour')
        if (granularity.value === 'min5') return bridgeT('market.detail.events.gold.hintFuturesMin5')
        return bridgeT('market.detail.events.gold.hintFuturesMinute')
      }
      if (granularity.value === 'day') return bridgeT('market.detail.events.gold.hintDay')
      if (granularity.value === 'hour') return bridgeT('market.detail.events.gold.hintHour')
      if (granularity.value === 'min5') return bridgeT('market.detail.events.gold.hintMin5')
      return bridgeT('market.detail.events.gold.hintMinute')
    }

    // 手动抓取：固定 key 复用同一 toast（§17.2），结束后整页数据刷新
    let pulling = false
    const handlePull = async () => {
      if (pulling) return
      pulling = true
      message.loading({ key: 'gold-pull', content: bridgeT('market.detail.events.gold.pullLoading'), duration: 0 })
      try {
        const res = await pullGoldQuotes()
        const data = res?.getData()
        if (data) {
          const failMsg = Object.entries(data.sourceStatus).map(([k, v]) => `${k}: ${v}`).join('；')
          const tail = data.intradayRows ? bridgeT('market.detail.events.gold.pullOkTail', { n: data.intradayRows }) : ''
          if (failMsg) message.warning({ key: 'gold-pull', content: bridgeT('market.detail.events.gold.pullWarn', { succ: data.okCount, n: data.total, tail, fail: failMsg }), duration: 5 })
          else message.success({ key: 'gold-pull', content: bridgeT('market.detail.events.gold.pullOk', { n: data.total, tail }), duration: 3 })
        } else {
          message.destroy('gold-pull')
        }
        await loadAll()
        refreshListTabs()
      } catch {
        message.destroy('gold-pull')
      } finally {
        pulling = false
      }
    }

    const toneOf = (v: number | null) => (v === null || v === 0 ? 'flat' : v > 0 ? 'up' : 'down')

    // 三张表的列定义在 setup 顶层固定引用（config 对象随列表长期存活，避免每次渲染重建抖动）
    // ---- 表格列与 Tab 配置：行情 / 预警 / 资讯 ----
    const quoteColumns = [
      { dataIndex: 'sourceId', title: bridgeT('market.detail.events.gold.colVariety'), width: 110 },
      { dataIndex: 'productName', title: bridgeT('market.detail.events.gold.colProduct'), minWidth: 130, customRender: ({ record }: { record: GoldQuoteRow }) => (
        <span>
          {record.sourceType === 'sinaFutures' && <Tag color="gold">{bridgeT("market.detail.events.gold.futures")}</Tag>}
          {record.productName || '-'}
        </span>
      ) },
      {
        dataIndex: 'latestPrice',
        title: bridgeT('market.detail.events.gold.colLatest'),
        width: 130,
        align: 'right' as const,
        customRender: ({ record }: { record: GoldQuoteRow }) => {
          // 沪银期货报价口径为元/千克（贵金属期货惯例），其余品种元/克——列头不再写死单一单位（2026-11-18）
          const unit = record.sourceId === 'AG0' ? bridgeT('market.ui.gold.unitKg') : bridgeT('market.ui.gold.unitG')
          return (
            <span class="ice-market-gold__price">
              {record.latestPrice === null ? '-' : Number(record.latestPrice).toFixed(2)}
              <span class="ice-market-gold__price-unit">{unit}</span>
            </span>
          )
        }
      },
      { dataIndex: 'prevClose', title: bridgeT('market.detail.events.gold.colPrevClose'), width: 100, align: 'right' as const, customRender: ({ text }: { text: number | null }) => (text === null ? '-' : Number(text).toFixed(2)) },
      {
        dataIndex: 'changeAmt',
        title: bridgeT('market.detail.events.gold.colChange'),
        width: 90,
        align: 'right' as const,
        customRender: ({ text }: { text: number | null }) => (
          <span class="ice-market-gold__change" data-change={toneOf(text === null ? null : Number(text))}>
            {text === null ? '-' : `${Number(text) > 0 ? '+' : ''}${Number(text).toFixed(2)}`}
          </span>
        )
      },
      {
        dataIndex: 'changePct',
        title: bridgeT('market.detail.events.gold.colChangePct'),
        width: 100,
        align: 'right' as const,
        customRender: ({ text }: { text: number | null }) => (
          <span class="ice-market-gold__change" data-change={toneOf(text === null ? null : Number(text))}>
            {text === null ? '-' : `${Number(text) > 0 ? '+' : ''}${Number(text).toFixed(2)}%`}
          </span>
        )
      },
      {
        dataIndex: 'pullTime',
        title: bridgeT('market.detail.events.gold.colUpdateTime'),
        width: 150,
        customRender: ({ text }: { text: string }) => (text ? formatDate(text, 'YYYY-MM-DD HH:mm') : '-')
      }
    ]

    const alertColumns = [
      { dataIndex: 'tradeDate', title: bridgeT('market.detail.events.gold.colTradeDate'), width: 110 },
      { dataIndex: 'sourceId', title: bridgeT('market.detail.events.gold.colVariety'), width: 110 },
      { dataIndex: 'productName', title: bridgeT('market.detail.events.gold.colProduct'), minWidth: 120, customRender: ({ text }: { text: string }) => text || '-' },
      {
        dataIndex: 'prevPrice',
        title: bridgeT('market.detail.events.gold.colVariation'),
        width: 160,
        customRender: ({ record }: { record: GoldAlertRow }) => (
          <span class="ice-market-gold__move">
            {record.prevPrice === null ? '-' : Number(record.prevPrice).toFixed(2)} → {record.currPrice === null ? '-' : Number(record.currPrice).toFixed(2)}
          </span>
        )
      },
      {
        dataIndex: 'changeAmt',
        title: bridgeT('market.detail.events.gold.colChange'),
        width: 150,
        align: 'right' as const,
        customRender: ({ record }: { record: GoldAlertRow }) => (
          <span class="ice-market-gold__change" data-change={record.direction}>
            {record.changeAmt === null ? '-' : `${Number(record.changeAmt) > 0 ? '+' : ''}${Number(record.changeAmt).toFixed(2)}`} / {record.changePct === null ? '-' : Number(record.changePct).toFixed(2)}%
          </span>
        )
      },
      {
        dataIndex: 'direction',
        title: bridgeT('market.detail.events.gold.colDirection'),
        width: 80,
        customRender: ({ text }: { text: string }) => (
          <Tag color={text === 'up' ? 'error' : 'success'}>{text === 'up' ? bridgeT('market.detail.events.gold.up') : bridgeT('market.detail.events.gold.down')}</Tag>
        )
      },
      {
        dataIndex: 'createdAt',
        title: bridgeT('market.detail.events.gold.colTriggerTime'),
        width: 150,
        customRender: ({ text }: { text: string }) => (text ? formatDate(text, 'YYYY-MM-DD HH:mm') : '-')
      }
    ]

    const newsColumns = [
      {
        dataIndex: 'publishedAt',
        title: bridgeT('market.detail.events.gold.colTime'),
        width: 150,
        customRender: ({ text }: { text: string }) => (text ? formatDate(text, 'YYYY-MM-DD HH:mm') : '-')
      },
      {
        dataIndex: 'title',
        title: bridgeT('market.detail.events.gold.colTitle'),
        minWidth: 300,
        customRender: ({ record }: { record: GoldNewsRow }) => {
          const title = stripHtml(record.title)
          return record.url ? (
            <a class="ice-market-gold__news-link" href={record.url} target="_blank" rel="noreferrer">
              {title}
            </a>
          ) : (
            title
          )
        }
      },
      {
        dataIndex: 'source',
        title: bridgeT('market.detail.events.gold.colSource'),
        width: 110,
        customRender: ({ text }: { text: string }) => <Tag>{sourceName(text, bridgeT)}</Tag>
      },
      {
        dataIndex: 'multiSourceConfirmed',
        title: bridgeT('market.detail.events.gold.colMulti'),
        width: 70,
        customRender: ({ record }: { record: GoldNewsRow }) => (record.multiSourceConfirmed ? <Tag color="red">{bridgeT("market.detail.events.multiSource")}</Tag> : '-')
      }
    ]

    // 三个表格 tab 的 config 固定引用（useTabSearchTable 内部据此创建 SearchTable）。
    // table 必须传对象：SearchTable 内部 tableColumns 只认 table.columns / table.value.columns，
    // 函数形态仅在 useSearchTable 的 _Table 路径被 useComputedValue 包装，config 分支不会。
    const quotesTab = {
      title: bridgeT('market.detail.events.gold.tabQuotes'),
      config: {
        key: 'market-gold-quotes',
        dataSource: () => quotes.value,
        table: {
          columns: quoteColumns,
          locale: { emptyText: bridgeT('market.detail.events.gold.emptyQuotes') }
        }
      }
    }

    const alertsTab = {
      title: bridgeT('market.detail.events.gold.tabAlerts'),
      config: {
        key: 'market-gold-alerts',
        requestURL: '/api/market/gold/alerts',
        table: {
          columns: alertColumns,
          locale: { emptyText: bridgeT('market.detail.events.gold.emptyAlerts') }
        }
      }
    }

    const newsTab = {
      title: bridgeT('market.detail.events.gold.tabNews'),
      config: {
        key: 'market-gold-news',
        requestURL: '/api/market/gold/news',
        table: {
          columns: newsColumns,
          locale: { emptyText: bridgeT('market.detail.events.gold.emptyNews') }
        }
      }
    }

    return () => (
      <div class="ice-market-gold">
        <div class="ice-market-gold__bar">
          {tradeDate.value && <span class="ice-market-gold__bar-date">{bridgeT("market.detail.events.gold.tradeDate", { d: tradeDate.value })}</span>}
          <Button type="primary" loading={loading.value} onClick={() => void handlePull()}>
            {bridgeT("market.detail.events.gold.refresh")}
          </Button>
        </div>

        {useTabSearchTable([
          quotesTab,
          withTabTitle(
            <div class="ice-market-gold__trend">
              <div class="ice-market-gold__trend-head">
                <Segmented
                  class="ice-market-gold__trend-granularity"
                  value={granularity.value}
                  onUpdate:value={(val) => {
                    // Segmented options 仅含四档粒度值，守卫收窄（与 shareHealth 同写法）
                    if (val === 'day' || val === 'hour' || val === 'min5' || val === 'minute') handleGranularityChange(val)
                  }}
                  options={[
                    { value: 'day', label: bridgeT('market.detail.events.gold.granDay') },
                    { value: 'hour', label: bridgeT('market.detail.events.gold.granHour') },
                    { value: 'min5', label: bridgeT('market.detail.events.gold.granMin5') },
                    { value: 'minute', label: bridgeT('market.detail.events.gold.granMinute') }
                  ]}
                />
                <span class="ice-market-gold__trend-hint">{granularityHint()}</span>
                <Select
                  class="ice-market-gold__trend-select"
                  value={activeSource.value}
                  onChange={(v: string) => handleSourceChange(v)}
                  options={[
                    {
                      label: bridgeT('market.detail.events.gold.spotGroup'),
                      options: sources.value.filter(s => s.sourceType !== 'sinaFutures').map(s => ({ value: s.sourceId, label: s.productName ?? s.sourceId }))
                    },
                    {
                      label: bridgeT('market.detail.events.gold.futuresGroup'),
                      options: sources.value.filter(s => s.sourceType === 'sinaFutures').map(s => ({ value: s.sourceId, label: bridgeT('market.detail.events.gold.futuresTag', { name: s.productName ?? s.sourceId }) }))
                    }
                  ].filter(g => g.options.length > 0)}
                />
              </div>
              {historyLoading.value ? (
                <div class="ice-market-gold__chart-loading">{bridgeT("market.detail.events.gold.loading")}</div>
              ) : trendPoints.value.length === 0 ? (
                <div class="ice-market-gold__chart-loading">
                  {isFuturesSource() && granularity.value === 'minute'
                    ? bridgeT('market.detail.events.gold.noMinuteHint')
                    : granularity.value === 'day'
                      ? bridgeT('market.detail.events.gold.emptyDay')
                      : granularity.value === 'min5'
                        ? bridgeT('market.detail.events.gold.emptyMin5')
                        : granularity.value === 'minute'
                          ? bridgeT('market.detail.events.gold.emptyMinute')
                          : bridgeT('market.detail.events.gold.emptyHour')}
                </div>
              ) : (
                <GoldTrendChart
                  points={trendPoints.value}
                  granularity={granularity.value}
                  label={sources.value.find(s => s.sourceId === activeSource.value)?.productName ?? activeSource.value}
                />
              )}
            </div>,
            bridgeT('market.detail.events.gold.tabTrend')
          ),
          alertsTab,
          newsTab
        ])}
      </div>
    )
  }
})
