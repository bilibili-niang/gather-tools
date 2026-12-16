import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import type { Tab } from '@/stores/tabs'
import { readLines } from '@/services/bridge'
import { useSettingsStore } from '@/stores/settings'
import { flushScroll, loadScroll, recordScroll } from '@/composables/scrollMemory'
import { getMarkdownRenderer } from './renderer'
import './MarkdownView.scss'

export default defineComponent({
  name: 'MarkdownView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const settings = useSettingsStore()

    const html = ref('')
    const error = ref<string | null>(null)
    const scroller = ref<HTMLElement | null>(null)

    function onScroll(): void {
      if (!scroller.value) return
      recordScroll(props.tab.path, scroller.value.scrollTop)
    }

    const renderer = computed(() => getMarkdownRenderer(settings.markdownParser))

    async function render(): Promise<void> {
      if (!props.tab.sessionId) {
        error.value = props.tab.error ?? '会话未建立'
        return
      }
      try {
        // MD 文档体量有限：全量行拼接后渲染（大文件场景 MD 不是目标格式）
        const all = await readLines(props.tab.sessionId, 0, 10_000_000)
        const md = all.map((l) => l.text).join('\n')
        html.value = renderer.value.render(md)
        error.value = null
        // 渲染完成后回显上次浏览位置（像素级）
        const saved = await loadScroll(props.tab.path)
        if (saved > 0 && scroller.value) {
          await nextTick()
          scroller.value.scrollTop = saved
        }
      } catch (e: unknown) {
        error.value = e instanceof Error ? e.message : String(e)
      }
    }

    onMounted(() => void render())
    watch(renderer, () => void render()) // 设置页即选即效（ADR-006）
    watch(
      () => props.tab.sessionId,
      () => void render(),
    )
    onBeforeUnmount(() => {
      if (scroller.value) void flushScroll(props.tab.path, scroller.value.scrollTop)
    })

    return () => (
      <div class="md-view" ref={scroller} onScrollPassive={onScroll}>
        {error.value && <div class="error-tip">{error.value}</div>}
        {/* 渲染输出已经 renderer 内 DOMPurify 强制消毒，无绕过路径 */}
        <article class="md-body" v-html={html.value} />
      </div>
    )
  },
})
