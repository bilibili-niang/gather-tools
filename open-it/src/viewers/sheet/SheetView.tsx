/**
 * xlsx/xls 表格预览（SheetJS 解析；虚拟滚动/筛选/排序/sheet 切换）
 * 加载策略：整文件字节（readFileBytes 50MB 上限）→ 动态 import parseSheet（xlsx 独立 chunk）
 */
import { computed, defineComponent, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { readFileBytes } from '@/services/bridge'
import type { SheetTable } from './parseSheet'
import './SheetView.scss'

export default defineComponent({
  name: 'SheetView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const ROW_HEIGHT = 24
    const MAX_BYTES = 50 * 1024 * 1024

    const sheetNames = ref<string[]>([])
    const activeSheet = ref('')
    const tables = ref(new Map<string, SheetTable>())
    const loading = ref(true)
    const loadError = ref<string | null>(null)

    const sortCol = ref(-1)
    const sortDir = ref<'asc' | 'desc'>('asc')
    const filterText = ref('')

    const container = ref<HTMLElement | null>(null)
    const scrollTop = ref(0)
    const clientH = ref(600)

    const table = computed<SheetTable>(
      () => tables.value.get(activeSheet.value) ?? { header: [], rows: [], truncated: false },
    )
    const header = computed(() => table.value.header)
    const truncated = computed(() => table.value.truncated)

    const viewRows = computed<string[][]>(() => {
      let data = table.value.rows
      if (filterText.value) {
        const q = filterText.value.toLowerCase()
        data = data.filter((r) => r.some((c) => c.toLowerCase().includes(q)))
      }
      if (sortCol.value >= 0 && sortCol.value < header.value.length) {
        const col = sortCol.value
        const dir = sortDir.value === 'asc' ? 1 : -1
        data = [...data].sort((a, b) => {
          const x = a[col] ?? ''
          const y = b[col] ?? ''
          const nx = Number(x)
          const ny = Number(y)
          const cmp =
            Number.isFinite(nx) && Number.isFinite(ny) && x !== '' && y !== '' ? nx - ny : x.localeCompare(y, 'zh-CN')
          return cmp * dir
        })
      }
      return data
    })

    const totalRows = computed(() => viewRows.value.length)
    const firstVisible = computed(() => Math.floor(scrollTop.value / ROW_HEIGHT))
    const visibleCount = computed(() => Math.ceil(clientH.value / ROW_HEIGHT) + 1)
    const rowRange = computed(() => {
      const from = Math.max(0, firstVisible.value)
      const to = Math.min(totalRows.value, firstVisible.value + visibleCount.value)
      return Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i)
    })

    function cycleSort(col: number): void {
      if (sortCol.value !== col) {
        sortCol.value = col
        sortDir.value = 'asc'
      } else if (sortDir.value === 'asc') {
        sortDir.value = 'desc'
      } else {
        sortCol.value = -1
      }
    }

    function pickSheet(e: Event): void {
      activeSheet.value = (e.target as HTMLSelectElement).value
      sortCol.value = -1
      sortDir.value = 'asc'
    }

    async function load(): Promise<void> {
      loadError.value = null
      loading.value = true
      tables.value = new Map()
      if (!props.tab.sessionId) {
        loadError.value = props.tab.error ?? '会话未建立'
        loading.value = false
        return
      }
      if ((props.tab.size ?? 0) > MAX_BYTES) {
        loadError.value = '工作簿超过 50MB 预览上限，可切 hex 视图或用系统程序打开'
        loading.value = false
        return
      }
      try {
        const bytes = await readFileBytes(props.tab.sessionId)
        const { loadWorkbook, sheetNamesOf, sheetToTable } = await import('./parseSheet')
        const wb = loadWorkbook(new Uint8Array(bytes))
        const names = sheetNamesOf(wb)
        sheetNames.value = names
        const built = new Map<string, SheetTable>()
        for (const name of names) built.set(name, sheetToTable(wb, name))
        tables.value = built
        activeSheet.value = names[0] ?? ''
      } catch (e: unknown) {
        loadError.value = e instanceof Error ? e.message : String(e)
      } finally {
        loading.value = false
      }
    }

    function onScroll(): void {
      if (!container.value) return
      scrollTop.value = container.value.scrollTop
      clientH.value = container.value.clientHeight
    }

    onMounted(() => void load())

    // sessionId 异步回填后重跑（CsvView 同款竞态修复）
    watch(
      () => props.tab.sessionId,
      (v, old) => {
        if (v && !old) void load()
      },
    )

    return () => (
      <div class="sheet-view">
        <div class="toolbar">
          {sheetNames.value.length > 1 && (
            <select class="sheet-select" value={activeSheet.value} onChange={pickSheet}>
              {sheetNames.value.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          )}
          <input v-model={filterText.value} class="filter-input" type="text" placeholder="筛选单元格（包含匹配）…" />
          <span class="stats">
            {loading.value ? '加载中…' : `${totalRows.value.toLocaleString()} 行 · ${header.value.length} 列`}
          </span>
        </div>
        {truncated.value && <p class="banner">工作表过大：已截断至前 100,000 行渲染，排序与筛选仅作用于已载入部分</p>}
        {loadError.value && <p class="banner error">{loadError.value}</p>}
        <div ref={container} class="grid" onScrollPassive={onScroll}>
          <div class="canvas" style={{ height: `${totalRows.value * ROW_HEIGHT + ROW_HEIGHT}px` }}>
            <div class="row head" style={{ top: 0, height: `${ROW_HEIGHT}px` }}>
              {header.value.map((h, i) => (
                <span class="cell head-cell" title={`${h}（点击排序）`} onClick={() => cycleSort(i)}>
                  {h || `列${i + 1}`}
                  {sortCol.value === i && <i class="sort-mark">{sortDir.value === 'asc' ? '↑' : '↓'}</i>}
                </span>
              ))}
            </div>
            {rowRange.value.map((ri) => (
              <div key={ri} class="row" style={{ top: `${(ri + 1) * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px` }}>
                {viewRows.value[ri]?.map((c, ci) => (
                  <span key={ci} class="cell" title={c}>
                    {c}
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  },
})
