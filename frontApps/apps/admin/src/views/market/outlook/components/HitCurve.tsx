/**
 * 命中曲线（需求 §6 HitCurve；附录 C.9 #2）
 *
 * 双系列：单轮基准涨跌柱（红涨绿跌 tooltip）+ 滚动命中率折线（近 N 轮窗口）。
 * 数据来自 GET /api/market/hit-stats 的 timeline（tradeDate+slot 升序）。
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { UniversalTransition } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { bridgeT } from '@pkg/utils'
import type { HitTimelineItem } from '@/api/market'
import { getChartThemePalette } from '../../chartTheme'

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, UniversalTransition, CanvasRenderer])

export default defineComponent({
  name: 'MarketHitCurve',
  props: {
    timeline: { type: Array as PropType<HitTimelineItem[]>, default: () => [] }
  },
  setup(props) {
    // ---- 图表状态：容器 / ECharts 实例 / 尺寸自适应 ----
    const el = ref<HTMLDivElement | null>(null)
    let chart: echarts.ECharts | null = null
    // 容器宽度变化（窗口拖动）后画布不会自动重排，ResizeObserver 驱动 resize
    let ro: ResizeObserver | null = null

    // ---- 图表渲染：命中时间线数据映射（ResizeObserver 自适应）----
    const render = () => {
      if (!chart) return
      // canvas 吃不到 CSS 变量，每次 render 现读主题色板；深浅切换由 theme-change 监听触发重渲染
      const theme = getChartThemePalette()
      const items = [...props.timeline].sort((a, b) =>
        a.tradeDate === b.tradeDate ? (a.slot > b.slot ? 1 : -1) : a.tradeDate > b.tradeDate ? 1 : -1
      )
      const labels = items.map(r => `${r.tradeDate.slice(5)} ${r.slot}`)
      const actuals = items.map(r => (r.actualChangePct === null || r.hit === null ? null : r.actualChangePct))
      // 滚动命中率（窗口 10 轮，仅计已回填轮次）
      const WINDOW = 10
      const hitRate: Array<number | null> = []
      let judged = 0
      let hitCount = 0
      for (const r of items) {
        if (r.hit !== null) {
          judged += 1
          if (r.hit) hitCount += 1
          hitRate.push(Number(((hitCount / judged) * 100).toFixed(1)))
        } else {
          hitRate.push(null)
        }
      }
      chart.setOption({
        tooltip: {
          trigger: 'axis',
          backgroundColor: theme.bgPopup,
          borderColor: theme.borderBase,
          textStyle: { color: theme.textBase }
        },
        legend: { top: 0, textStyle: { color: theme.textSecondary } },
        grid: { left: 48, right: 48, top: 32, bottom: 28 },
        xAxis: {
          type: 'category',
          data: labels,
          axisLabel: { color: theme.textSecondary },
          axisLine: { lineStyle: { color: theme.borderSplit } }
        },
        yAxis: [
          {
            type: 'value',
            name: bridgeT('market.ui.chart.changePct'),
            nameTextStyle: { color: theme.textSecondary },
            axisLabel: { color: theme.textSecondary, formatter: (v: number) => `${v}%` },
            splitLine: { lineStyle: { color: theme.borderSplit } }
          },
          {
            type: 'value',
            name: bridgeT('market.ui.chart.hitRate'),
            nameTextStyle: { color: theme.textSecondary },
            min: 0,
            max: 100,
            axisLabel: { color: theme.textSecondary, formatter: (v: number) => `${v}%` },
            splitLine: { show: false }
          }
        ],
        series: [
          {
            name: bridgeT('market.ui.chart.baseline'),
            type: 'bar',
            data: actuals,
            itemStyle: { color: (p: any) => (Number(p.value) >= 0 ? '#f5222d' : '#52c41a') }
          },
          {
            name: bridgeT('market.ui.chart.rollingHitRate'),
            type: 'line',
            yAxisIndex: 1,
            data: hitRate,
            connectNulls: true,
            showSymbol: true,
            color: '#5b8ff9'
          }
        ]
      })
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
    watch(() => props.timeline, render, { deep: false })
    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', render)
      ro?.disconnect()
      ro = null
      chart?.dispose()
      chart = null
    })

    return () => <div ref={el} class="ice-hit-curve" />
  }
})
