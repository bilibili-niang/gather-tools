/**
 * 收盘走势图（需求 §6 QuoteChart；附录 C.9 #1）
 *
 * echarts/core 按需注册；四种类型切换：折线 / 面积 / K线（单标的 OHLC）/ 涨跌幅（日均红涨绿跌柱）。
 * 多标的折线在价格量级差 ≥20 倍时自动拆双 Y 轴（小量级标的挂右轴），避免小值序列贴地不可读。
 * 数据来自当前页行情快照（≤8 条线防糊）；红涨绿跌仅用于 K线/涨跌幅着色，主线用主题色区分标的。
 * 深浅主题跟随：canvas 吃不到 CSS 变量，每次 render 现读主题色板，theme-change 事件触发重渲染。
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, CandlestickChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { UniversalTransition } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { bridgeT } from '@pkg/utils'
import { Radio, Select } from '@pkg/ui'
import type { MarketQuoteRow } from '@/api/market'
import { getChartThemePalette } from '../../chartTheme'
import { changeText } from '@/constants/market'

echarts.use([LineChart, BarChart, CandlestickChart, GridComponent, LegendComponent, TooltipComponent, UniversalTransition, CanvasRenderer])

const SERIES_COLORS = ['#5b8ff9', '#5ad8a6', '#f6bd16', '#e8684a', '#9270ca', '#ff9d4d', '#2ca1c9', '#7262fd']
// A股口径：红涨绿跌（勿反），与列表涨跌幅/日历热力同一组色
const UP_COLOR = '#f5222d'
const DOWN_COLOR = '#52c41a'

const CHART_TYPES = [
  { value: 'line', label: bridgeT('market.ui.chart.line') },
  { value: 'area', label: bridgeT('market.ui.chart.area') },
  { value: 'candle', label: bridgeT('market.ui.chart.candle') },
  { value: 'change', label: bridgeT('market.ui.chart.changePct') }
] as const

type ChartType = (typeof CHART_TYPES)[number]['value']

export default defineComponent({
  name: 'MarketQuoteChart',
  props: {
    records: { type: Array as PropType<MarketQuoteRow[]>, default: () => [] }
  },
  setup(props) {
    // ---- 图表状态：容器 / 图表类型 / K 线标的 / ECharts 实例 ----
    const el = ref<HTMLDivElement | null>(null)
    const chartType = ref<ChartType>('line')
    const candleSymbol = ref<string>('')
    const symbolOptions = ref<{ value: string; label: string }[]>([])
    let chart: echarts.ECharts | null = null
    // 容器宽度变化（双列↔纵排、窗口拖动）后画布不会自动重排，ResizeObserver 驱动 resize
    let ro: ResizeObserver | null = null

    // ---- 图表渲染：折线/K 线切换 + 数据映射（ResizeObserver 自适应）----
    const render = () => {
      if (!chart) return
      const theme = getChartThemePalette()
      const bySymbol = new Map<string, MarketQuoteRow[]>()
      for (const r of props.records) {
        if (!bySymbol.has(r.symbol)) bySymbol.set(r.symbol, [])
        bySymbol.get(r.symbol)!.push(r)
      }
      const symbols = Array.from(bySymbol.keys()).slice(0, 8)
      const dates = Array.from(new Set(props.records.map(r => r.tradeDate))).sort()
      if (dates.length === 0) {
        chart.clear()
        return
      }
      symbolOptions.value = symbols.map(s => {
        const name = bySymbol.get(s)!.find(r => r.symbolName)?.symbolName ?? ''
        return { value: s, label: name ? s + ' ' + name : s }
      })
      if (!candleSymbol.value || !symbols.includes(candleSymbol.value)) candleSymbol.value = symbols[0] ?? ''

      const tooltipBase = { backgroundColor: theme.bgPopup, borderColor: theme.borderBase, textStyle: { color: theme.textBase } }
      const gridBase = { left: 48, right: 16, top: 32, bottom: 28 }
      const catAxis = (data: string[]) => ({
        type: 'category' as const,
        data,
        axisLabel: { color: theme.textSecondary },
        axisLine: { lineStyle: { color: theme.borderSplit } }
      })
      const legend = { top: 0, type: 'scroll' as const, textStyle: { color: theme.textSecondary } }

      // 价格量级自动双 Y 轴：中位价最大/最小比 ≥20 时，小量级标的挂右轴（splitLine 只留左轴，避免两套网格打架）
      const medians = new Map<string, number>()
      for (const s of symbols) {
        const closes = bySymbol.get(s)!.map(r => Number(r.close)).filter(v => !Number.isNaN(v)).sort((a, b) => a - b)
        medians.set(s, closes.length > 0 ? closes[Math.floor(closes.length / 2)] : 0)
      }
      const positive = symbols.map(s => medians.get(s) ?? 0).filter(v => v > 0)
      const ratio = positive.length > 1 ? Math.max(...positive) / Math.min(...positive) : 1
      const dualY = ratio >= 20
      const threshold = positive.length > 1 ? Math.sqrt(Math.max(...positive) * Math.min(...positive)) : 0
      const axisIndex = (s: string) => (dualY && (medians.get(s) ?? 0) < threshold ? 1 : 0)
      const yAxis = dualY
        ? [
            { type: 'value' as const, scale: true, axisLabel: { color: theme.textSecondary }, splitLine: { lineStyle: { color: theme.borderSplit } } },
            { type: 'value' as const, scale: true, axisLabel: { color: theme.textSecondary }, splitLine: { show: false } }
          ]
        : { type: 'value' as const, scale: true, axisLabel: { color: theme.textSecondary }, splitLine: { lineStyle: { color: theme.borderSplit } } }

      let option: Record<string, unknown>
      if (chartType.value === 'candle') {
        // K线：单标的（多标的蜡烛互相遮挡无意义），下拉切换；缺 O/H/L/C 任一值的日期剔除
        const rows = bySymbol.get(candleSymbol.value) ?? []
        const hasOhlc = (r: MarketQuoteRow | undefined) =>
          r !== undefined && r.open !== null && r.close !== null && r.low !== null && r.high !== null
        const cDates = dates.filter(d => hasOhlc(rows.find(x => x.tradeDate === d)))
        const cData = cDates.map(d => {
          const r = rows.find(x => x.tradeDate === d)!
          return [Number(r.open), Number(r.close), Number(r.low), Number(r.high)]
        })
        option = {
          tooltip: {
            trigger: 'axis',
            ...tooltipBase,
            formatter: (ps: any) => {
              const p = Array.isArray(ps) ? ps[0] : ps
              const row = rows.find(x => x.tradeDate === p.axisValue)
              const o = p.value[0], c = p.value[1], lo = p.value[2], h = p.value[3]
              return p.axisValue + '<br/>' + p.marker + bridgeT('market.ui.chart.ohlc', { o, c, lo, h }) +
                (row ? '<br/>' + changeText(row.changePct) : '')
            }
          },
          grid: { ...gridBase, top: 16 },
          xAxis: catAxis(cDates),
          yAxis,
          series: [{
            name: candleSymbol.value,
            type: 'candlestick',
            data: cData,
            itemStyle: { color: UP_COLOR, color0: DOWN_COLOR, borderColor: UP_COLOR, borderColor0: DOWN_COLOR }
          }]
        }
      } else if (chartType.value === 'change') {
        // 涨跌幅：同日全标的均值柱，红正绿负，与日历热力同一口径
        const means = dates.map(d => {
          const pcts = props.records.filter(r => r.tradeDate === d && r.changePct !== null).map(r => Number(r.changePct))
          return pcts.length === 0 ? null : Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(2))
        })
        option = {
          tooltip: {
            trigger: 'axis',
            ...tooltipBase,
            formatter: (ps: any) =>
              ps.map((p: any) => p.axisValue + ' ' + (p.value > 0 ? '+' : '') + p.value + '%').join('<br/>')
          },
          grid: { ...gridBase, top: 16 },
          xAxis: catAxis(dates),
          yAxis: {
            type: 'value' as const,
            axisLabel: { color: theme.textSecondary, formatter: (v: number) => v + '%' },
            splitLine: { lineStyle: { color: theme.borderSplit } }
          },
          series: [{
            name: bridgeT('market.ui.chart.dailyChange'),
            type: 'bar',
            barMaxWidth: 18,
            data: means.map(v => ({ value: v, itemStyle: { color: (v ?? 0) > 0 ? UP_COLOR : DOWN_COLOR } }))
          }]
        }
      } else {
        // 折线 / 面积：按标的分线（面积加 15% 透明填充）
        option = {
          tooltip: {
            trigger: 'axis',
            ...tooltipBase,
            formatter: (params: any) => {
              if (!Array.isArray(params) || params.length === 0) return ''
              const lines = params.map((p: any) => {
                const row = bySymbol.get(p.seriesName)?.find(x => x.tradeDate === p.axisValue)
                const pct = row ? changeText(row.changePct) : ''
                return p.marker + p.seriesName + ' ' + Number(p.value).toFixed(4) + ' ' + pct
              })
              return params[0].axisValue + '<br/>' + lines.join('<br/>')
            }
          },
          legend,
          grid: dualY ? { ...gridBase, right: 56 } : gridBase,
          xAxis: catAxis(dates),
          yAxis,
          series: symbols.map((symbol, i) => ({
            name: symbol,
            type: 'line',
            showSymbol: false,
            emphasis: { focus: 'series' },
            yAxisIndex: axisIndex(symbol),
            data: dates.map(d => bySymbol.get(symbol)?.find(x => x.tradeDate === d)?.close ?? null),
            color: SERIES_COLORS[i % SERIES_COLORS.length],
            ...(chartType.value === 'area' ? { areaStyle: { opacity: 0.15 } } : {})
          }))
        }
      }
      // 类型切换后 series 数量/结构不同，必须整体替换避免旧 series 残留
      chart.setOption(option, { notMerge: true })
    }

    onMounted(() => {
      if (!el.value) return
      chart = echarts.init(el.value)
      render()
      // 深浅切换（html[theme] 变更）后重渲染，canvas 配色跟随主题
      window.addEventListener('theme-change', render)
      ro = new ResizeObserver(() => chart?.resize())
      ro.observe(el.value)
    })
    watch([() => props.records, chartType, candleSymbol], render)
    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', render)
      ro?.disconnect()
      ro = null
      chart?.dispose()
      chart = null
    })

    return () => (
      <div class="ice-quote-chart">
        <div class="ice-quote-chart__toolbar">
          <Radio.Group
            value={chartType.value}
            size="small"
            buttonStyle="solid"
            onChange={(e: { target: { value: ChartType } }) => { chartType.value = e.target.value }}
          >
            {CHART_TYPES.map(t => (
              <Radio.Button key={t.value} value={t.value}>{t.label}</Radio.Button>
            ))}
          </Radio.Group>
          {chartType.value === 'candle' && (
            <Select
              class="ice-quote-chart__symbol"
              size="small"
              value={candleSymbol.value || undefined}
              onChange={(v: string) => { candleSymbol.value = v }}
              options={symbolOptions.value}
            />
          )}
        </div>
        <div ref={el} class="ice-quote-chart__canvas" />
      </div>
    )
  }
})