/**
 * hex 视图（M3：二进制/未知格式的兜底查看，铁律 3）
 * 虚拟滚动 + 分批字节读取（512 行/批）；纯计算在 hexData.ts
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { readBytes } from '@/services/bridge'
import { flushScroll, loadScroll, recordScroll } from '@/composables/scrollMemory'
import { hexOffset, hexRowCount, hexRows } from './hexData'
import { offsetForLine, totalHeight, visibleRange } from '@/viewers/text/virtualScroll'
import './HexView.scss'

const LINE_HEIGHT = 20
const ROWS_PER_FETCH = 512
const OVERSCAN_ROWS = 32

export default defineComponent({
  name: 'HexView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const scroller = ref<HTMLElement | null>(null)
    const scrollTop = ref(0)
    const viewportH = ref(600)
    const rowBytes = ref(new Map<number, Uint8Array>())
    const sessionError = ref<string | null>(props.tab.error)

    const totalRows = computed(() => hexRowCount(props.tab.size ?? 0))

    const displayRange = computed(() =>
      visibleRange({
        lineHeight: LINE_HEIGHT,
        viewportHeight: viewportH.value,
        scrollTop: scrollTop.value,
        totalLines: totalRows.value,
        overscanLines: OVERSCAN_ROWS,
      }),
    )

    const renderedRows = computed(() => {
      const out: ReturnType<typeof hexRows> = []
      for (let r = displayRange.value.start; r < displayRange.value.end; r += 1) {
        const batch = rowBytes.value.get(Math.floor(r / ROWS_PER_FETCH))
        if (!batch) continue
        const within = batch.subarray((r % ROWS_PER_FETCH) * 16, ((r % ROWS_PER_FETCH) + 1) * 16)
        out.push(...hexRows(within, r * 16))
      }
      return out
    })

    let loadSeq = 0

    async function ensureRows(start: number, end: number): Promise<void> {
      if (!props.tab.sessionId || end <= start) return
      const firstBatch = Math.floor(start / ROWS_PER_FETCH)
      const lastBatch = Math.floor(Math.max(start, end - 1) / ROWS_PER_FETCH)
      const seq = ++loadSeq
      for (let b = firstBatch; b <= lastBatch; b += 1) {
        if (rowBytes.value.has(b)) continue
        try {
          const bytes = await readBytes(props.tab.sessionId, b * ROWS_PER_FETCH * 16, ROWS_PER_FETCH * 16)
          if (seq !== loadSeq) return
          rowBytes.value.set(b, new Uint8Array(bytes))
        } catch (e: unknown) {
          sessionError.value = e instanceof Error ? e.message : String(e)
          return
        }
      }
    }

    function onScroll(): void {
      if (!scroller.value) return
      scrollTop.value = scroller.value.scrollTop
      // 滚动记忆：以 16 字节行为单位
      recordScroll(props.tab.path, Math.floor(scrollTop.value / LINE_HEIGHT))
      const r = displayRange.value
      void ensureRows(r.start, r.end)
    }

    /** 回显上次浏览位置（总行数由 size 直接可得，无需等待索引） */
    async function restoreScroll(): Promise<void> {
      const line = await loadScroll(props.tab.path)
      if (line > 0 && scroller.value) {
        const maxScroll = Math.max(0, totalHeight(totalRows.value, LINE_HEIGHT) - viewportH.value)
        const target = Math.min(line * LINE_HEIGHT, maxScroll)
        scroller.value.scrollTop = target
        onScroll()
      }
    }

    function measure(): void {
      if (!scroller.value) return
      viewportH.value = scroller.value.clientHeight
      const r = displayRange.value
      void ensureRows(r.start, r.end)
    }

    onMounted(() => {
      measure()
    })

    onBeforeUnmount(() => {
      void flushScroll(props.tab.path, Math.floor(scrollTop.value / LINE_HEIGHT))
      rowBytes.value = new Map()
    })

    watch(
      () => props.tab.sessionId,
      () => {
        rowBytes.value = new Map()
        void measure()
        void restoreScroll()
      },
    )

    return () => (
      <div class="hex-view">
        <div class="hex-head">
          <span class="h-offset">偏移</span>
          <span class="h-hex">00 01 02 03 04 05 06 07 08 09 0A 0B 0C 0D 0E 0F</span>
          <span class="h-ascii">ASCII</span>
        </div>
        {sessionError.value && <div class="error-tip">{sessionError.value}</div>}
        <div ref={scroller} class="hex-scroller" onScrollPassive={onScroll}>
          <div class="hex-canvas" style={{ height: `${totalHeight(totalRows.value, LINE_HEIGHT)}px` }}>
            {renderedRows.value.map((row) => (
              <div key={row.offset} class="hex-row" style={{ top: `${offsetForLine(row.offset / 16, LINE_HEIGHT)}px` }}>
                <span class="cell-offset">{hexOffset(row.offset)}</span>
                <span class="cell-hex">
                  {row.hex.map((h, i) => (
                    <b key={i} class={{ 'byte-nul': h === '00' }}>
                      {h}
                    </b>
                  ))}
                </span>
                <span class="cell-ascii">{row.ascii}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  },
})
