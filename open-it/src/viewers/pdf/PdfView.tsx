/**
 * PDF 查看器（用户需求：真预览替代 hex 兜底）——pdfjs-dist 渲染
 * 分页虚拟化：只渲染可视页 ±1 页的 canvas，GB 级 PDF 也不卡
 */
import { defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { readFileBytes } from '@/services/bridge'
import './PdfView.scss'

export default defineComponent({
  name: 'PdfView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const scroller = ref<HTMLElement | null>(null)
    const error = ref<string | null>(null)
    const loading = ref(true)
    const pageCount = ref(0)
    const currentPage = ref(1)
    const pageCanvases = ref(new Map<number, HTMLCanvasElement>())
    const scrollTop = ref(0)
    const clientH = ref(600)

    // pdfjs 文档句柄（类型从动态 import 推断）
    type PdfDoc = import('pdfjs-dist').PDFDocumentProxy
    let doc: PdfDoc | null = null
    let renderSeq = 0

    async function load(): Promise<void> {
      error.value = null
      try {
        if (!props.tab.sessionId) throw new Error(props.tab.error ?? '会话未建立')
        const bytes = await readFileBytes(props.tab.sessionId)
        const pdfjs = await import('pdfjs-dist')
        // worker 以 ?url 资产引入（vite），跨线程解析不卡 UI
        pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.mjs?url')).default
        const task = pdfjs.getDocument({ data: new Uint8Array(bytes) })
        doc = await task.promise
        pageCount.value = doc.numPages
        currentPage.value = 1
        await renderVisible()
      } catch (e: unknown) {
        error.value = e instanceof Error ? e.message : String(e)
      } finally {
        loading.value = false
      }
    }

    /** 渲染单页到 canvas（简单宽度适配容器） */
    async function renderPage(n: number): Promise<HTMLCanvasElement> {
      if (!doc) throw new Error('文档未加载')
      const page = await doc.getPage(n)
      const containerW = scroller.value?.clientWidth ?? 900
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(2, Math.max(0.3, (containerW - 32) / base.width))
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.floor(viewport.width)
      canvas.height = Math.floor(viewport.height)
      canvas.className = 'pdf-page'
      canvas.dataset.page = String(n)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas 2d 上下文不可用')
      await page.render({ canvasContext: ctx, viewport }).promise
      return canvas
    }

    /** 可视页 ±1 渲染；页高先按首页估（统一占位高度，渲染后 canvas 就位） */
    async function renderVisible(): Promise<void> {
      if (!doc || pageCount.value === 0) return
      const seq = ++renderSeq
      const perPage = estPageHeight()
      const first = Math.max(1, Math.floor(scrollTop.value / perPage) - 1)
      const last = Math.min(pageCount.value, Math.ceil((scrollTop.value + clientH.value) / perPage) + 1)
      const keep = new Set<number>()
      for (let n = first; n <= last; n++) keep.add(n)
      const next = new Map<number, HTMLCanvasElement>()
      for (const [n, c] of pageCanvases.value) if (keep.has(n)) next.set(n, c)
      for (let n = first; n <= last; n++) {
        if (next.has(n)) continue
        const canvas = await renderPage(n)
        if (seq !== renderSeq) return // 期间滚动了，丢弃本轮
        next.set(n, canvas)
      }
      pageCanvases.value = next
      // 当前页码（顶边所在页）
      currentPage.value = Math.min(
        pageCount.value,
        Math.max(1, Math.floor((scrollTop.value + perPage * 0.4) / perPage) + 1),
      )
    }

    let firstPageH = 0
    function estPageHeight(): number {
      if (firstPageH > 0) return firstPageH
      const any = pageCanvases.value.get(1)
      firstPageH = any ? any.height + 16 : 1000
      return firstPageH
    }

    /** slot 挂载回调：把对应页 canvas 放进容器（canvas 由 renderVisible 管理） */
    function mountPage(n: number, el: HTMLElement | null): void {
      if (!el) return
      const canvas = pageCanvases.value.get(n)
      if (canvas && canvas.parentElement !== el) {
        el.replaceChildren(canvas)
      }
    }

    function onScroll(): void {
      if (!scroller.value) return
      scrollTop.value = scroller.value.scrollTop
      clientH.value = scroller.value.clientHeight
      void renderVisible()
    }

    onMounted(() => void load())

    // sessionId 异步回填后重跑（四个 viewer 同款竞态模式）
    watch(
      () => props.tab.sessionId,
      (v, old) => {
        if (v && !old) void load()
      },
    )
    onBeforeUnmount(() => {
      void doc?.destroy()
    })

    return () => (
      <div class="pdf-view">
        <div class="pdf-toolbar">
          {!loading.value && !error.value && (
            <span>
              {currentPage.value} / {pageCount.value} 页
            </span>
          )}
          {loading.value && <span>加载中…</span>}
        </div>
        {error.value && <p class="pdf-error">{error.value}</p>}
        <div ref={scroller} class="pdf-scroll" onScrollPassive={onScroll}>
          <div class="pdf-stack" style={{ height: `${Math.max(1, pageCount.value) * estPageHeight()}px` }}>
            {Array.from({ length: pageCount.value }, (_, i) => i + 1).map((n) => (
              <div
                key={n}
                class="pdf-slot"
                style={{ top: `${(n - 1) * estPageHeight()}px`, height: `${estPageHeight() - 16}px` }}
              >
                {pageCanvases.value.has(n) && (
                  <span ref={(el) => mountPage(n, el as HTMLElement | null)} class="pdf-mount" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  },
})
