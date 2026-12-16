import './symbol-graph.scss'
import { Graph } from '@antv/g6'
import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { graphColors } from '../graphColors'
import { resolvedTheme } from '../theme'

type Mode = 'file' | 'focus'

/**
 * C2 符号级引用图：文件双击下钻 → 符号展开视图（graph:symbols）；
 * 单符号聚焦 → 径向邻域（graph:neighborhood，方向/跳数可调）。面包屑三级回退。
 * E2：主题切换按新色集重建（同 DependencyGraph）。
 */
export default defineComponent({
  name: 'SymbolGraph',
  props: {
    filePath: { type: String, required: true },
    symbolId: { type: String, default: null },
    onSelectSymbol: { type: Function, required: true },
    onBack: { type: Function, required: true },
  },
  setup(props) {
    const mode = ref<Mode>('file')
    const direction = ref<'refs' | 'refBy'>('refBy')
    const depth = ref<1 | 2>(1)
    const centerName = ref('')
    const truncated = ref(false)
    const empty = ref(false)
    const container = ref<HTMLDivElement | null>(null)
    let graph: Graph | null = null

    const colorOf = (reachability: string): string => {
      const colors = graphColors(resolvedTheme.value)
      return reachability === 'unreachable'
        ? colors.unreachable
        : reachability === 'unreachable-but-dynamic-ref'
          ? colors.dynamicSuspect
          : colors.reachable
    }

    function destroyGraph(): void {
      graph?.destroy()
      graph = null
    }

    function bindNodeEvents(): void {
      graph?.on('node:click', (evt: unknown) => {
        const id = (evt as { target?: { id?: string } }).target?.id
        if (!id) return
        props.onSelectSymbol?.({ id, filePath: props.filePath, line: 0 })
      })
      graph?.on('node:dblclick', (evt: unknown) => {
        const id = (evt as { target?: { id?: string } }).target?.id
        if (!id) return
        // 双击符号 → 通知父级更新 symbolId → props watch 触发聚焦渲染（C2 §4.2）
        void enterFocus(id)
      })
    }

    async function renderFileSymbols(): Promise<void> {
      if (!container.value || !window.codeScope) return
      const res = await window.codeScope.graph.symbols(props.filePath)
      empty.value = res.symbols.length === 0
      if (empty.value) {
        destroyGraph()
        return
      }
      graph = new Graph({
        container: container.value,
        autoResize: true,
        autoFit: 'view',
        data: {
          nodes: res.symbols.map((s) => ({
            id: s.id,
            data: { label: s.name, reachability: s.reachability, size: s.kind === 'class' ? 16 : s.kind === 'function' ? 12 : 8, exported: s.isExported, line: s.line, filePath: props.filePath },
          })),
          edges: [],
        },
        node: {
          style: (d: unknown) => {
            const data = (d as { data?: { label?: string; reachability?: string; size?: number } }).data ?? {}
            return { size: data.size ?? 8, fill: colorOf(data.reachability ?? ''), labelText: data.label ?? '', labelFontSize: 10, labelPlacement: 'bottom' as const }
          },
        },
        layout: { type: 'radial', unitRadius: 80, linkDistance: 80 },
        behaviors: ['zoom-canvas', 'drag-canvas', 'drag-element', 'hover-activate'],
      })
      bindNodeEvents()
      await graph.render()
    }

    async function enterFocus(_id: string): Promise<void> {
      mode.value = 'focus'
      await renderFocus()
    }

    async function renderFocus(): Promise<void> {
      if (!container.value || !window.codeScope || !props.symbolId) return
      const res = await window.codeScope.graph.neighborhood({
        symbolId: props.symbolId,
        direction: direction.value,
        depth: depth.value,
      })
      truncated.value = res.truncated
      centerName.value = res.center?.name ?? ''
      empty.value = !res.center && res.nodes.length === 0
      if (empty.value) {
        destroyGraph()
        return
      }
      const colors = graphColors(resolvedTheme.value)
      graph = new Graph({
        container: container.value,
        autoResize: true,
        autoFit: 'view',
        data: {
          nodes: [
            ...(res.center ? [{ id: res.center.id, data: { label: res.center.name, reachability: res.center.reachability, level: 0 } }] : []),
            ...res.nodes.map((n) => ({ id: n.id, data: { label: n.name, reachability: n.reachability, level: n.level } })),
          ],
          edges: res.edges.map((e) => ({ id: `${e.source}\u0000${e.target}`, source: e.source, target: e.target, data: { kind: e.kind } })),
        },
        node: {
          style: (d: unknown) => {
            const data = (d as { data?: { label?: string; reachability?: string; level?: number } }).data ?? {}
            return {
              size: (data.level ?? 0) === 0 ? 26 : (data.level ?? 0) === 1 ? 14 : 8,
              fill: colorOf(data.reachability ?? ''),
              labelText: data.label ?? '',
              labelFontSize: (data.level ?? 0) === 2 ? 8 : 10,
              labelOpacity: (data.level ?? 0) === 2 ? 0.7 : 1,
              labelPlacement: 'bottom' as const,
            }
          },
        },
        edge: {
          style: { stroke: colors.edge, lineWidth: 1, endArrow: true },
        },
        layout: { type: 'radial', unitRadius: 100 },
        behaviors: ['zoom-canvas', 'drag-canvas', 'drag-element', 'hover-activate'],
      })
      bindNodeEvents()
      await graph.render()
    }

    async function rerender(): Promise<void> {
      destroyGraph()
      if (mode.value === 'file') await renderFileSymbols()
      else await renderFocus()
    }

    watch(() => [props.filePath, props.symbolId], () => void rerender())
    watch([direction, depth], () => {
      if (mode.value === 'focus') void renderFocus()
    })
    // E2：主题切换 → 按新色集重建
    window.addEventListener('theme-change', onThemeChange)
    function onThemeChange(): void {
      void rerender()
    }
    // 首帧渲染（原 .vue 版漏挂载期调用，首屏图不出现）
    onMounted(() => void rerender())

    onBeforeUnmount(() => {
      window.removeEventListener('theme-change', onThemeChange)
      destroyGraph()
    })

    function backToFile(): void {
      mode.value = 'file'
      props.onBack?.('file')
    }

    return () => (
      <div class="sym-graph">
        <div class="sym-graph__breadcrumb">
          <button class="sym-graph__crumb" onClick={backToFile}>
            文件
          </button>
          <span class="sym-graph__sep">/</span>
          <span class="sym-graph__crumb sym-graph__crumb--current">
            {mode.value === 'focus' ? centerName.value || '符号' : '符号'}
          </span>
        </div>

        {mode.value === 'focus' && (
          <div class="sym-graph__toolbar">
            <div class="ws-seg">
              <button class={{ 'ws-seg__item': true, 'ws-seg__item--active': direction.value === 'refBy' }} onClick={() => (direction.value = 'refBy')}>
                被谁引用
              </button>
              <button class={{ 'ws-seg__item': true, 'ws-seg__item--active': direction.value === 'refs' }} onClick={() => (direction.value = 'refs')}>
                引用了谁
              </button>
            </div>
            <div class="ws-seg">
              <button class={{ 'ws-seg__item': true, 'ws-seg__item--active': depth.value === 1 }} onClick={() => (depth.value = 1)}>
                1 跳
              </button>
              <button class={{ 'ws-seg__item': true, 'ws-seg__item--active': depth.value === 2 }} onClick={() => (depth.value = 2)}>
                2 跳
              </button>
            </div>
          </div>
        )}

        {truncated.value && <span class="sym-graph__trunc">邻域超 300 节点已截断</span>}

        {empty.value && <div class="sym-graph__empty">该文件无可探索符号</div>}
        <div ref={container} class="sym-graph__canvas" />
      </div>
    )
  },
})
