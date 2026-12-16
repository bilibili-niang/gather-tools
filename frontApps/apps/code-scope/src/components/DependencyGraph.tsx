import './dependency-graph.scss'
import { Graph } from '@antv/g6'
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { graphColors } from '../graphColors'
import { resolvedTheme } from '../theme'

/**
 * C1 文件级依赖图（G6 v5 力导向）+ C4 未引用着色。
 * 节点 = 文件（不可达→error 色 / 动态疑似→warning 色 / 可达→默认色）；
 * 边 = 引用（权重合并）。工具条：放大/缩小/适配。
 * C2 下钻：双击文件节点 onDrillSymbol，父级切符号图。
 * E2：画布色不走 CSS 变量，监听 theme-change 按新色集重建。
 */
export default defineComponent({
  name: 'DependencyGraph',
  props: {
    onDrillSymbol: { type: Function, required: true },
    onSelectFile: { type: Function, required: true },
  },
  setup(props) {
    const container = ref<HTMLDivElement | null>(null)
    const aggregated = ref(false)
    let graph: Graph | null = null

    function destroyGraph(): void {
      graph?.destroy()
      graph = null
    }

    async function render(): Promise<void> {
      if (!container.value || !window.codeScope) return
      destroyGraph()
      const graphData = (await window.codeScope.graph.query()) as {
        nodes: { id: string; label: string; dir: string; reachability: string }[]
        edges: { source: string; target: string; weight: number }[]
        cycleEdges?: string[]
        aggregated?: boolean
      }
      aggregated.value = Boolean(graphData.aggregated)
      const cycleEdgeSet = new Set(graphData.cycleEdges ?? [])
      const colors = graphColors(resolvedTheme.value)
      // C4 着色：不可达=error / 动态疑似=warning / 可达=默认（颜色在数据侧预算，规避 NodeData.data 联合类型）
      const colorOf = (reachability: string): string =>
        reachability === 'unreachable'
          ? colors.unreachable
          : reachability === 'unreachable-but-dynamic-ref'
            ? colors.dynamicSuspect
            : colors.reachable

      graph = new Graph({
        container: container.value,
        autoResize: true,
        data: {
          nodes: graphData.nodes.map((n) => ({
            id: n.id,
            data: { label: n.label, reachability: n.reachability, dir: n.dir },
          })),
          edges: graphData.edges.map((e) => ({
            id: `${e.source}\u0000${e.target}`,
            source: e.source,
            target: e.target,
            data: { weight: e.weight, isCycle: cycleEdgeSet.has(`${e.source}#${e.target}`) },
          })),
        },
        node: {
          style: (d: unknown) => {
            const data = (d as { data?: { label?: string; reachability?: string } }).data ?? {}
            return {
              size: 20,
              fill: colorOf(data.reachability ?? ''),
              labelText: data.label ?? '',
              labelFontSize: 10,
              labelPlacement: 'bottom' as const,
              labelCursor: 'pointer' as const,
              cursor: 'pointer' as const,
            }
          },
        },
        edge: {
          style: (d: unknown) => {
            const data = (d as { data?: { weight?: number; isCycle?: boolean } }).data ?? {}
            return {
              stroke: data.isCycle ? colors.cycleEdge : colors.edge,
              lineWidth: data.isCycle ? Math.min(3.5, 1 + (data.weight ?? 0) * 0.5) : Math.min(3, 0.6 + (data.weight ?? 0) * 0.4),
              endArrow: true,
            }
          },
        },
        layout: {
          type: 'force',
          linkDistance: 90,
          nodeStrength: -300,
          preventOverlap: true,
        },
        behaviors: ['zoom-canvas', 'drag-canvas', 'drag-element', 'hover-activate'],
        autoFit: 'view',
      })
      // C2 下钻入口：双击文件节点切符号图（C1 §4.2）
      graph.on('node:dblclick', (evt: unknown) => {
        const id = (evt as { target?: { id?: string } }).target?.id
        if (!id) return
        props.onDrillSymbol?.(id)
      })
      // 点击节点：打开该文件详情（右栏联动，单击轻量操作）
      graph.on('node:click', (evt: unknown) => {
        const id = (evt as { target?: { id?: string } }).target?.id
        if (!id) return
        props.onSelectFile?.(id)
      })

      await graph.render()
    }

    onMounted(() => {
      void render()
      // E2：主题切换 → 按新色集重建
      window.addEventListener('theme-change', onThemeChange)
    })
    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', onThemeChange)
      destroyGraph()
    })

    function onThemeChange(): void {
      void render()
    }

    async function fitView(): Promise<void> {
      await graph?.fitView()
    }
    async function zoomIn(): Promise<void> {
      await graph?.zoomBy(1.25)
    }
    async function zoomOut(): Promise<void> {
      await graph?.zoomBy(0.8)
    }

    return () => {
      const colors = graphColors(resolvedTheme.value)
      const legendItems = [
        { label: '确定零引用', color: colors.unreachable },
        { label: '疑似未使用', color: colors.dynamicSuspect },
        { label: '正常引用', color: colors.reachable },
        { label: '循环依赖边', color: colors.cycleEdge },
      ]
      return (
        <div class="dep-graph">
          <div ref={container} class="dep-graph__canvas" />
          <div class="dep-graph__toolbar">
            <button title="放大" onClick={zoomIn}>
              ＋
            </button>
            <button title="缩小" onClick={zoomOut}>
              －
            </button>
            <button title="适配画布" onClick={fitView}>
              ⤢
            </button>
          </div>
          {aggregated.value && <div class="dep-graph__notice">文件数超过 2000，已按目录聚合展示（C1 降级模式）</div>}
          <div class="dep-graph__legend">
            {legendItems.map((item) => (
              <span key={item.label}>
                <i class="dep-graph__swatch" style={{ '--swatch-color': item.color }} />
                {item.label}
              </span>
            ))}
            <span class="dep-graph__hint">双击下钻符号图 · 单击查看详情</span>
          </div>
        </div>
      )
    }
  },
})
