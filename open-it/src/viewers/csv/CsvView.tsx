/**
 * CSV 表格化（产品需求 §3.3 v1.5：虚拟滚动/排序/筛选）
 * 加载策略：行流读完或 MAX_ROWS 截断（超限黄条明示）；全量在内存后排序/筛选可用
 */
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { advanceIndex, readLines } from '@/services/bridge'
import { flushScroll, loadScroll, recordScroll } from '@/composables/scrollMemory'
import { CsvAssembler, buildTable } from './parseCsv'
import './CsvView.scss'

export default defineComponent({
  name: 'CsvView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const ROW_HEIGHT = 24
    const MAX_ROWS = 100_000

    const rows = ref<string[][]>([])
    const header = ref<string[]>([])
    const truncated = ref(false)
    const loading = ref(true)
    const loadError = ref<string | null>(null)
    const rowCount = ref(0)

    const sortCol = ref(-1)
    const sortDir = ref<'asc' | 'desc'>('asc')
    const filterText = ref('')

    const container = ref<HTMLElement | null>(null)
    const scrollTop = ref(0)
    const clientH = ref(600)

    const viewRows = computed<string[][]>(() => {
      let data = rows.value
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

    async function load(): Promise<void> {
      loadError.value = null
      if (!props.tab.sessionId) {
        loadError.value = props.tab.error ?? '会话未建立'
        loading.value = false
        return
      }
      const assembler = new CsvAssembler()
      const logical: string[] = []
      let cursor = 0
      try {
        // 行索引就绪前 readLines 空窗：等索引推进（CSV 需要顺序全量）
        for (;;) {
          const batch = await readLines(props.tab.sessionId, cursor, 2000)
          if (batch.length === 0) {
            const st = await advanceIndex(props.tab.sessionId)
            if (st.done) break
            await new Promise((r) => window.setTimeout(r, 60))
            continue
          }
          for (const line of batch) {
            const logicalLine = assembler.feed(line.text)
            if (logicalLine !== null) logical.push(logicalLine)
          }
          cursor += batch.length
          if (logical.length > MAX_ROWS + 1) {
            truncated.value = true
            break
          }
        }
        const tail = assembler.flush()
        if (tail !== null) logical.push(tail)
      } catch (e: unknown) {
        loadError.value = e instanceof Error ? e.message : String(e)
        loading.value = false
        return
      }
      const table = buildTable(logical.slice(0, MAX_ROWS + 1))
      header.value = table.header
      rows.value = table.rows
      rowCount.value = table.rows.length
      loading.value = false
      await restoreScroll()
    }

    function onScroll(): void {
      if (!container.value) return
      scrollTop.value = container.value.scrollTop
      clientH.value = container.value.clientHeight
      // 滚动记忆：像素级
      recordScroll(props.tab.path, scrollTop.value)
    }

    /** 加载完成后回显上次浏览位置（排序/筛选后行数变化，仅做 clamp） */
    async function restoreScroll(): Promise<void> {
      const saved = await loadScroll(props.tab.path)
      if (saved > 0 && container.value) {
        await nextTick()
        const maxScroll = Math.max(0, container.value.scrollHeight - container.value.clientHeight)
        container.value.scrollTop = Math.min(saved, maxScroll)
      }
    }

    onMounted(() => void load())

    // sessionId 异步回填后重跑（TextView 同款竞态修复）
    watch(
      () => props.tab.sessionId,
      (v, old) => {
        if (v && !old) void load()
      },
    )

    onBeforeUnmount(() => {
      if (container.value) void flushScroll(props.tab.path, container.value.scrollTop)
    })

    return () => (
      <div class="csv-view">
        <div class="toolbar">
          <input v-model={filterText.value} class="filter-input" type="text" placeholder="筛选单元格（包含匹配）…" />
          <span class="stats">
            {loading.value ? '加载中…' : `${rowCount.value.toLocaleString()} 行 · ${header.value.length} 列`}
          </span>
        </div>
        {truncated.value && (
          <p class="banner">文件过大：已截断至前 {MAX_ROWS.toLocaleString()} 行渲染，排序与筛选仅作用于已载入部分</p>
        )}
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
