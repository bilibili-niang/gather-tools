/**
 * 真人活跃趋势图（.docs/12-03/真人活跃看板方案.md）
 *
 * 走 market 域 chartTheme 统一主题适配：canvas 不吃 CSS 变量，每次 render 读当前
 * 主题变量；监听 theme-change + ResizeObserver，卸载 dispose。禁止裸起 echarts.init。
 * 主线为跨表去重 DAU；play/interaction 仅 tooltip 参考（与 dau 重叠不可相加）。
 */
import { defineComponent, computed, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import * as echarts from 'echarts/core'
import { LineChart } from 'echarts/charts'
import { GridComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import { bridgeT } from '@pkg/utils'
import { getChartThemePalette } from '@/views/market/chartTheme'
import type { DailyActive } from '@/api/adminActiveUser'

echarts.use([LineChart, GridComponent, TooltipComponent, CanvasRenderer])

const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export default defineComponent({
  name: 'ActiveTrendChart',
  props: {
    points: { type: Array as PropType<DailyActive[]>, default: () => [] }
  },
  setup(props) {
    // ---- 实例句柄：图表容器 / echarts 实例 / 尺寸观察器 ----
    const el = ref<HTMLDivElement | null>(null)
    let chart: echarts.ECharts | null = null
    let ro: ResizeObserver | null = null

    // ---- 数据转换：日期标签 + DAU 数值（主折线，play/interaction 仅在 tooltip 参考） ----
    const labels = computed(() => props.points.map(row => row.date.slice(5)))
    const values = computed(() => props.points.map(row => row.dau))

    // ---- 渲染：读当前主题变量生成 option，setOption(notMerge) 刷新折线 ----
    const render = () => {
      if (!el.value || !props.points.length) return
      const palette = getChartThemePalette()
      const lineColor = cssVar('--ice-color-primary')

      chart?.setOption(
        {
          backgroundColor: 'transparent',
          grid: { left: 48, right: 20, top: 24, bottom: 36 },
          tooltip: {
            trigger: 'axis',
            backgroundColor: palette.bgPopup,
            borderColor: palette.borderBase,
            textStyle: { color: palette.textBase, fontSize: 12 },
            formatter: (params: unknown) => {
              const list = params as Array<{ dataIndex: number }>
              if (!list?.length) return ''
              const row = props.points[list[0].dataIndex]
              if (!row) return ''
              return [
                row.date,
                bridgeT('activeUser.chart.dau', '真人活跃（去重）：{count}', { count: row.dau }),
                bridgeT('activeUser.chart.sources', '播放：{play} · 互动：{interaction}', { play: row.play, interaction: row.interaction })
              ].join('<br/>')
            }
          },
          xAxis: {
            type: 'category',
            data: labels.value,
            axisLabel: { color: palette.textSecondary, fontSize: 11 },
            axisLine: { lineStyle: { color: palette.borderSplit } }
          },
          yAxis: {
            type: 'value',
            minInterval: 1,
            axisLabel: { color: palette.textSecondary, fontSize: 11 },
            splitLine: { lineStyle: { color: palette.borderSplit } }
          },
          series: [
            {
              name: bridgeT('activeUser.chart.series', '真人活跃'),
              type: 'line',
              data: values.value,
              smooth: true,
              showSymbol: false,
              symbol: 'circle',
              symbolSize: 5,
              lineStyle: { width: 2, color: lineColor },
              itemStyle: { color: lineColor },
              areaStyle: { color: lineColor, opacity: 0.12 }
            }
          ]
        },
        true
      )
    }

    const onThemeChange = () => render()

    // ---- 响应：数据变化 / 主题切换重绘；窗口 resize 由 ResizeObserver 驱动 ----
    // 窗口切换/刷新会换掉 points 引用；不监听时 echarts 停留在首次 30 天数据（实测）
    watch(() => props.points, () => render(), { flush: 'post' })

    // ---- 生命周期：挂载初始化 + 监听，卸载清理监听/观察器/图表实例 ----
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

    return () => <div ref={el} class="active-user-chart" />
  }
})
