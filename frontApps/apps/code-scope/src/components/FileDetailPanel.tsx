import './file-detail-panel.scss'
import { createHighlighterCoreSync } from 'shiki/core'
import { createOnigurumaEngine } from 'shiki/engine/oniguruma'
import { computed, defineComponent, ref, watch, type PropType } from 'vue'

/**
 * D3 代码查看器（右栏）：shiki 语法高亮 + 行号 + 定义行高亮 + 引用位置列表。
 * shiki 按需 load（首行触发动态 import，失败回退纯文本）；
 * 高亮固定 github-dark 主题（深色底代码块在明暗两主题下均可读，避免双主题翻倍 chunk）。
 */
export default defineComponent({
  name: 'FileDetailPanel',
  props: {
    issue: { type: Object as PropType<IssueItemPayload | null>, default: null },
    projectRoot: { type: String, required: true },
  },
  setup(props) {
    const content = ref('')
    const refs = ref<{ from: string; to: string; kind: string; fromFile: string }[]>([])
    const error = ref('')

    watch(
      () => [props.issue?.id, props.projectRoot],
      async () => {
        const bridge = window.codeScope
        if (!bridge || !props.issue) return
        try {
          const res = await bridge.file.read({ projectRoot: props.projectRoot, filePath: props.issue.filePath })
          content.value = res.content
          error.value = ''
        } catch (e) {
          content.value = ''
          error.value = String(e)
        }
        const refsRes = await bridge.refs.query(props.issue.id)
        refs.value = refsRes.records
      },
      { immediate: true },
    )

    const lines = computed(() => content.value.split('\n'))

    /** shiki 高亮 HTML（失败回退 null → 纯文本行渲染） */
    const highlighted = ref<string | null>(null)

    /** shiki 按需引擎（仅 typescript/tsx/javascript/vue 四语言 + 单主题，异步初始化） */
    let highlighter: ReturnType<typeof createHighlighterCoreSync> | null = null
    let highlighterReady: Promise<boolean> | null = null

    async function ensureHighlighter(): Promise<boolean> {
      if (highlighter) return true
      if (!highlighterReady) {
        highlighterReady = (async () => {
          try {
            const [typescript, javascript, vue, theme, engine] = await Promise.all([
              import('shiki/langs/typescript.mjs'),
              import('shiki/langs/javascript.mjs'),
              import('shiki/langs/vue.mjs'),
              import('shiki/themes/github-dark-default.mjs'),
              createOnigurumaEngine(import('shiki/wasm')),
            ])
            highlighter = createHighlighterCoreSync({
              langs: [typescript.default, javascript.default, vue.default],
              themes: [theme.default],
              engine,
            })
            return true
          } catch {
            return false
          }
        })()
      }
      return highlighterReady
    }

    async function renderHighlight(): Promise<void> {
      highlighted.value = null
      if (!content.value) return
      const ext = props.issue?.filePath.split('.').pop() ?? 'ts'
      const lang = (
        { ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', vue: 'vue' } as Record<string, string>
      )[ext]
      if (!lang) return
      const ok = await ensureHighlighter()
      if (!ok || !highlighter) return
      try {
        highlighted.value = highlighter.codeToHtml(content.value, { lang, theme: 'github-dark-default' })
      } catch {
        highlighted.value = null
      }
    }

    watch(content, () => void renderHighlight())

    function lineClass(line: number): string {
      if (props.issue && line === props.issue.position?.line) return 'is-target'
      return ''
    }

    return () => {
      const issue = props.issue
      return (
        <aside class="d3">
          {issue ? (
            <>
              <p class="d3__path" title={issue.filePath}>
                {issue.filePath}
              </p>
              <p class="d3__name">
                {issue.kind !== 'file' ? (
                  <span class={`d3__tag d3__tag--${issue.level}`}>{issue.level === 'confirmed' ? '确定' : '疑似'}</span>
                ) : (
                  <span class="d3__tag d3__tag--file">文件</span>
                )}
                {issue.name}
              </p>
              {issue.reason && issue.kind !== 'file' && <p class="d3__reason">{issue.reason}</p>}

              <div class={{ d3__code: true, 'd3__code--hl': Boolean(highlighted.value) }}>
                {highlighted.value ? (
                  <div class="d3__hl" innerHTML={highlighted.value} />
                ) : (
                  lines.value.map((line, i) => (
                    <div key={i} class={`d3__line ${lineClass(i + 1)}`}>
                      <span class="d3__no">{i + 1}</span>
                      <code>{line}</code>
                    </div>
                  ))
                )}
              </div>

              <section class="d3__refs">
                <p class="d3__refs-title">引用位置（{refs.value.length}）</p>
                {refs.value.length === 0 && (
                  <p class="d3__none">没有找到任何引用位置——与「确定零引用」结论一致</p>
                )}
                <ul>
                  {refs.value.map((r, i) => (
                    <li key={i}>
                      <span class="d3__ref-kind">{r.kind}</span>
                      {r.fromFile}
                    </li>
                  ))}
                </ul>
              </section>

              {error.value && <p class="d3__error">{error.value}</p>}
            </>
          ) : (
            <p class="d3__empty">点击清单或图中的对象查看详情</p>
          )}
        </aside>
      )
    }
  },
})
