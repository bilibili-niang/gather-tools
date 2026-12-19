/**
 * 日历热力图（需求 §6 CalendarHeatmap；附录 C.9 #1）
 *
 * 日涨跌幅热力：同日多源/多标的 changePct 均值 → 红正绿负（A股口径，visualMap 双色）。
 * 展示近一年区间（数据不足时自动收缩到实际范围）。
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts/core'
import { CalendarComponent, TooltipComponent, VisualMapComponent } from 'echarts/components'
import { HeatmapChart } from 'echarts/charts'
import { UniversalTransition } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'
import { bridgeT } from '@pkg/utils'
import type { MarketQuoteRow } from '@/api/market'
import { getChartThemePalette } from '../../chartTheme'

echarts.use([HeatmapChart, CalendarComponent, TooltipComponent, VisualMapComponent, UniversalTransition, CanvasRenderer])

export default defineComponent({
  name: 'MarketCalendarHeatmap',
  props: {
    records: { type: Array as PropType<MarketQuoteRow[]>, default: () => [] }
  },
  setup(props) {
    // ---- 图表状态：容器 / ECharts 实例 / 尺寸自适应 ----
    const el = ref<HTMLDivElement | null>(null)
    let chart: echarts.ECharts | null = null
    // 容器宽度变化（双列↔纵排、窗口拖动）后画布不会自动重排，ResizeObserver 驱动 resize
    let ro: ResizeObserver | null = null

    // ---- 图表渲染：日历热力数据映射（ResizeObserver 自适应）----
    const render = () => {
      if (!chart) return
      // canvas 吃不到 CSS 变量，每次 render 现读主题色板；深浅切换由 theme-change 监听触发重渲染
      const theme = getChartThemePalette()
      // 同日聚合：全部标的 changePct 均值（方向当日整体冷热）
      const byDate = new Map<string, { sum: number; n: number }>()
      for (const r of props.records) {
        if (r.changePct === null) continue
        const cur = byDate.get(r.tradeDate) ?? { sum: 0, n: 0 }
        cur.sum += r.changePct
        cur.n += 1
        byDate.set(r.tradeDate, cur)
      }
      const data = Array.from(byDate.entries())
        .map(([d, v]) => [d, Number((v.sum / v.n).toFixed(2))])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
      if (data.length === 0) {
        chart.clear()
        return
      }
      const first = String(data[0][0])
      const year = first.slice(0, 4)
      chart.setOption({
        tooltip: {
          backgroundColor: theme.bgPopup,
          borderColor: theme.borderBase,
          textStyle: { color: theme.textBase },
          formatter: (p: any) => bridgeT('market.ui.chart.heatmapTip', { date: p.value[0], v: (p.value[1] > 0 ? '+' : '') + p.value[1] })
        },
        // 竖向色条靠右（原顶部横排 calculable 会压住月份标签），上下文字标注 ±2%
        visualMap: {
          min: -2,
          max: 2,
          calculable: false,
          orient: 'vertical',
          right: 6,
          top: 'middle',
          itemWidth: 10,
          itemHeight: 96,
          text: ['+2%', '-2%'],
          textStyle: { color: theme.textSecondary, fontSize: 11 },
          // 绿(负) → 中性档取容器卡片底色（随主题，深色下不再是刺眼白块） → 红(正)
          inRange: { color: ['#52c41a', theme.bgCanvas, '#f5222d'] }
        },
        calendar: {
          top: 34,
          left: 56,
          right: 8,
          // 固定格子尺寸：auto 宽在窄容器/换行布局下会算出畸形格子（版式翻车根因）
          cellSize: [12, 13],
          // range 固定全年：数据仅数日时收缩 range 会产生巨型格子（一行两格铺满、遮挡 visualMap）
          range: [`${year}-01-01`, `${year}-12-31`],
          // 格子底透明（默认白块，深色卡片上炸眼）+ 1px 边框织出全年空格子网格
          itemStyle: { color: 'transparent', borderColor: theme.borderSplit, borderWidth: 1 },
          // 月边界分隔线（GitHub 风格全年热力）
          splitLine: { show: true, lineStyle: { color: theme.borderSplit, width: 1 } },
          yearLabel: { show: false },
          monthLabel: { nameMap: 'ZH', color: theme.textSecondary },
          dayLabel: { nameMap: 'ZH', firstDay: 1, color: theme.textSecondary, fontSize: 11 }
        },
        series: [
          {
            type: 'heatmap',
            coordinateSystem: 'calendar',
            data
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
    watch(() => props.records, render, { deep: false })
    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', render)
      ro?.disconnect()
      ro = null
      chart?.dispose()
      chart = null
    })

    return () => <div ref={el} class="ice-calendar-heatmap" />
  }
})
