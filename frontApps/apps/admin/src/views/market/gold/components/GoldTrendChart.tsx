/**
 * 黄金品种历史走势图（黄金行情监听 M1，.docs/11-12/黄金行情监听需求.md；
 * 盘中细粒度 M5，.docs/11-18/黄金盘中细粒度行情需求.md）
 *
 * echarts/core 按需注册 + chartTheme 统一主题适配（market 域惯例，禁止自起 echarts.init）；
 * 单品种单线，红涨绿跌只用于区间首尾比较，主线走主题色。
 * 数据入参统一为 points（四档粒度均由 GoldBarRow 映射），
 * 粒度只影响 X 轴时间标签格式：day → YYYY-MM-DD；hour/min5/minute → MM-DD HH:mm。
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { GoldGranularity } from '@/api/market'
import { bridgeT } from '@pkg/utils'
import { getChartThemePalette } from '../../chartTheme'

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])

/** 统一图入参：time = 原始时间串（日线 'YYYY-MM-DD' / 细粒度 'YYYY-MM-DD HH:mm'），value = 收盘价 */
export interface GoldTrendPoint {
  time: string
  value: number | null
}

/** X 轴/tooltip 时间标签：day 维持完整 YYYY-MM-DD（既有展示不变），细粒度截到分 */
const formatBarLabel = (time: string, granularity: GoldGranularity): string =>
  granularity === 'day' ? time : `${time.slice(5, 10)} ${time.slice(11, 16)}`

export default defineComponent({
  name: 'GoldTrendChart',
  props: {
    points: { type: Array as PropType<GoldTrendPoint[]>, default: () => [] },
    /** 图例名（品种展示名） */
    label: { type: String, default: '' },
    /** 粒度（决定 X 轴时间标签格式） */
    granularity: { type: String as PropType<GoldGranularity>, default: 'day' }
  },
  setup(props) {
    // ---- 图表状态：容器 / ECharts 实例 / 主题跟随 / 自适应 ----
    const el = ref<HTMLDivElement | null>(null)
    let chart: echarts.ECharts | null = null
    // 容器宽度变化后画布不会自动重排，ResizeObserver 驱动 resize（chartTheme 先例）
    let ro: ResizeObserver | null = null

    // ---- 图表渲染：黄金趋势数据映射（主题切换重绘 + 自适应）----
    const render = () => {
      if (!el.value || !props.points.length) return
      const palette = getChartThemePalette()
      const labels = props.points.map(p => formatBarLabel(p.time, props.granularity))
      const prices = props.points.map(p => p.value)
      const first = prices.find((p): p is number => p !== null)
      const last = [...prices].reverse().find((p): p is number => p !== null)
      const up = first !== undefined && last !== undefined && last >= first
      const lineColor = up ? '#f5222d' : '#52c41a' // 区间红涨绿跌（A股口径）

      // notMerge=true：品种/粒度切换时全量替换 option——merge 模式下 category 轴旧 labels
      // 会残留（新旧序列长度不同时轴数据串位），2026-11-18 静态审查发现的真 bug
      chart?.setOption(
        {
          backgroundColor: 'transparent',
          grid: { left: 56, right: 24, top: 28, bottom: 40 },
          tooltip: {
            trigger: 'axis',
            backgroundColor: palette.bgPopup,
            borderColor: palette.borderBase,
            textStyle: { color: palette.textBase, fontSize: 12 },
            valueFormatter: (v: unknown) => (v === null || v === undefined ? '-' : Number(v).toFixed(2))
          },
          xAxis: {
            type: 'category',
            data: labels,
            axisLabel: { color: palette.textSecondary, fontSize: 11 },
            axisLine: { lineStyle: { color: palette.borderSplit } }
          },
          yAxis: {
            type: 'value',
            scale: true,
            axisLabel: { color: palette.textSecondary, fontSize: 11 },
            splitLine: { lineStyle: { color: palette.borderSplit } }
          },
          series: [
            {
              name: props.label || bridgeT('market.detail.events.gold.chartLegend'),
              type: 'line',
              data: prices,
              symbol: 'circle',
              symbolSize: 5,
              lineStyle: { width: 2, color: lineColor },
              itemStyle: { color: lineColor }
            }
          ]
        },
        true
      )
    }

    const onThemeChange = () => render()

    onMounted(() => {
      if (!el.value) return
      chart = echarts.init(el.value)
      render()
      ro = new ResizeObserver(() => chart?.resize())
      ro.observe(el.value)
      window.addEventListener('theme-change', onThemeChange)
    })

    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', onThemeChange)
      ro?.disconnect()
      ro = null
      chart?.dispose()
      chart = null
    })

    watch(
      () => [props.points, props.granularity],
      () => render(),
      { deep: true }
    )

    return () => <div ref={el} class="gold-trend-chart__canvas" />
  }
})
