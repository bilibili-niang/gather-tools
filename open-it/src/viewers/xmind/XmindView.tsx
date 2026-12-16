/**
 * XMind 查看器（v1.5）：zip 解包（fflate）→ content.json → 缩进节点树
 */
import { defineComponent, onMounted, ref, watch, type PropType } from 'vue'
import { unzipSync } from 'fflate'
import type { Tab } from '@/stores/tabs'
import { readFileBytes } from '@/services/bridge'
import { extractContentJson, flattenXmind, parseXmindContent } from './parseXmind'
import './XmindView.scss'

export default defineComponent({
  name: 'XmindView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const flat = ref<{ title: string; depth: number }[]>([])
    const error = ref<string | null>(null)
    const loading = ref(true)

    async function load(): Promise<void> {
      error.value = null
      try {
        if (!props.tab.sessionId) throw new Error(props.tab.error ?? '会话未建立')
        const bytes = await readFileBytes(props.tab.sessionId)
        const files = unzipSync(new Uint8Array(bytes))
        const jsonText = extractContentJson(files)
        const { root } = parseXmindContent(jsonText)
        flat.value = flattenXmind(root)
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
      <div class="xmind-view">
        <div class="xmind-head">
          <span class="xmind-title">{flat.value[0]?.title ?? props.tab.name}</span>
        </div>
        {loading.value && <p class="xmind-hint">解析中…</p>}
        {!loading.value && error.value && <p class="xmind-error">{error.value}</p>}
        {!loading.value && !error.value && (
          <div class="xmind-tree">
            {flat.value.map((n, i) => (
              <div
                key={i}
                class={{ 'xmind-node': true, root: n.depth === 0 }}
                style={{ paddingLeft: `${n.depth * 24 + 12}px` }}
              >
                {n.title}
              </div>
            ))}
          </div>
        )}
      </div>
    )
  },
})
