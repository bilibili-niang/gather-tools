/**
 * Word 查看器（v1.5）：docx-preview 渲染（docx = zip + OOXML，库内自解压）
 * .doc 老格式（OLE2）无轻量渲染方案，保持 hex 兜底（registry 静态路由）
 */
import { defineComponent, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { readFileBytes } from '@/services/bridge'
import './WordView.scss'

export default defineComponent({
  name: 'WordView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const container = ref<HTMLElement | null>(null)
    const error = ref<string | null>(null)
    const loading = ref(true)

    async function load(): Promise<void> {
      error.value = null
      try {
        if (!props.tab.sessionId) throw new Error(props.tab.error ?? '会话未建立')
        const bytes = await readFileBytes(props.tab.sessionId)
        const { renderAsync } = await import('docx-preview')
        // 默认参数渲染（inWrapper 等）——自定义参数组合曾致 section 丢失（实测 0 section 0 文字）
        await renderAsync(new Uint8Array(bytes), container.value ?? undefined)
      } catch (e: unknown) {
        error.value = e instanceof Error ? e.message : String(e)
      } finally {
        loading.value = false
      }
    }

    onMounted(async () => {
      await load()
    })

    // sessionId 异步回填后重跑（TextView 同款竞态修复）
    watch(
      () => props.tab.sessionId,
      (v, old) => {
        if (v && !old) void load()
      },
    )

    return () => (
      <div class="word-view">
        {loading.value && <p class="hint">渲染中…</p>}
        {!loading.value && error.value && <p class="error">{error.value}</p>}
        {/* v-show 语义：docx-preview 直接渲染进容器，出错时保留 DOM 仅隐藏（jsx 不用 v-show 指令） */}
        <div ref={container} class="docx-container" style={{ display: error.value ? 'none' : '' }} />
      </div>
    )
  },
})
