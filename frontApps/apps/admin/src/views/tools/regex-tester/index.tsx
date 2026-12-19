import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Checkbox, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '正则表达式测试',
  description: '正则实时匹配测试，支持 g/i/m/s/u/v flags 勾选与匹配结果高亮。',
  keywords: ['正则', 'regex', '匹配', '测试', 'flags'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface FlagDef {
  key: string
  label: string
}

const FLAGS: FlagDef[] = [
  { key: 'g', label: 'tools.ui.regexFlagG' },
  { key: 'i', label: 'tools.ui.regexFlagI' },
  { key: 'm', label: 'tools.ui.regexFlagM' },
  { key: 's', label: 'tools.ui.regexFlagS' },
  { key: 'u', label: 'tools.ui.regexFlagU' },
  { key: 'v', label: 'tools.ui.regexFlagV' }
]

interface MatchItem {
  text: string
  index: number
  groups: string[]
}

/** 正则测试器（W2）：表达式 + flags + 测试文本 → 匹配列表与高亮预览 */
export default defineComponent({
  name: 'ToolsRegexTester',
  setup() {
    // ---- 状态：表达式 / flags / 测试文本 ----
    const { t } = useI18n()
    const pattern = ref('\\d+')
    const activeFlags = ref<string[]>(['g'])
    const text = ref('订单 2026 号，共 3 件，合计 99.5 元。')

    // ---- 派生：编译正则 → 匹配列表 → 高亮分段 ----
    const compiled = computed<{ ok: true; regex: RegExp } | { ok: false; message: string }>(() => {
      if (!pattern.value.trim()) return { ok: false, message: '' }
      try {
        const flags = activeFlags.value.join('')
        // 'v' 与 'u' 互斥（同时开浏览器直接抛错），先手工剔除
        const normalized = flags.includes('v') ? flags.replace('u', '') : flags
        return { ok: true, regex: new RegExp(pattern.value, normalized) }
      } catch (e) {
        return { ok: false, message: (e as Error).message }
      }
    })

    const matches = computed<MatchItem[]>(() => {
      if (!compiled.value.ok || !compiled.value.regex.global) {
        if (compiled.value.ok) {
          const m = compiled.value.regex.exec(text.value)
          return m ? [{ text: m[0], index: m.index, groups: m.slice(1) }] : []
        }
        return []
      }
      const items: MatchItem[] = []
      const regex = new RegExp(compiled.value.regex.source, compiled.value.regex.flags)
      let m: RegExpExecArray | null
      let guard = 0
      while ((m = regex.exec(text.value)) !== null) {
        items.push({ text: m[0], index: m.index, groups: m.slice(1) })
        if (m[0] === '') regex.lastIndex += 1 // 零宽匹配防死循环
        guard += 1
        if (guard > 5000) break
      }
      return items
    })

    /** 高亮分段：匹配段与非匹配段交错 */
    const segments = computed<{ text: string; hit: boolean }[]>(() => {
      if (!matches.value.length) return [{ text: text.value, hit: false }]
      const parts: { text: string; hit: boolean }[] = []
      let cursor = 0
      for (const m of matches.value) {
        if (m.index > cursor) parts.push({ text: text.value.slice(cursor, m.index), hit: false })
        parts.push({ text: m.text, hit: true })
        cursor = m.index + m.text.length
      }
      if (cursor < text.value.length) parts.push({ text: text.value.slice(cursor), hit: false })
      return parts
    })

    // ---- 交互：flags 勾选 ----
    const toggleFlag = (key: string, checked: boolean) => {
      activeFlags.value = checked
        ? [...new Set([...activeFlags.value, key])]
        : activeFlags.value.filter((f) => f !== key)
    }

    // ---- 渲染：表达式/flags 输入 + 匹配结果 + 高亮预览 ----
    return () => (
      <ToolPageShell title={t('tools.item.regex-tester.title')} description={t('tools.item.regex-tester.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field regex-pane__pattern">
              <span class="tool-plain__label">{t('tools.ui.regexExpression')}</span>
              <Input
                value={pattern.value}
                placeholder={t('tools.ui.regexPlaceholder')}
                onChange={(e: { target: { value: string } }) => (pattern.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">Flags</span>
          <div class="tool-plain__controls">
            {FLAGS.map((flag) => (
              <Checkbox
                key={flag.key}
                checked={activeFlags.value.includes(flag.key)}
                onChange={(e: { target: { checked: boolean } }) => toggleFlag(flag.key, e.target.checked)}
              >
                {t(flag.label)}
              </Checkbox>
            ))}
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.regexTestText')}</span>
          <Input type="textarea"
            value={text.value}
            autoSize={{ minRows: 4, maxRows: 10 }}
            onChange={(e: { target: { value: string } }) => (text.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!compiled.value.ok ? (
            compiled.value.message ? (
              <div class="transform-pane__error" role="alert">{compiled.value.message}</div>
            ) : null
          ) : (
            <>
              <span class="tool-plain__label">{t('tools.ui.regexHighlight', { count: matches.value.length })}</span>
              <div class="regex-pane__preview">
                {segments.value.map((seg, i) =>
                  seg.hit ? (
                    <mark key={i} class="regex-pane__hit">{seg.text}</mark>
                  ) : (
                    <span key={i}>{seg.text}</span>
                  )
                )}
              </div>
              {matches.value.length ? (
                <>
                  <div class="tool-plain__divider" />
                  <span class="tool-plain__label">{t('tools.ui.regexMatchList')}</span>
                  <div class="unit-pane__grid">
                    {matches.value.slice(0, 100).map((m, i) => (
                      <div key={`${m.index}-${i}`} class="unit-pane__row-static">
                        <span class="unit-pane__row-name">#{i + 1} @ {m.index}</span>
                        <span class="unit-pane__row-value">
                          {m.text || t('tools.ui.regexEmptyMatch')}
                          {m.groups.length ? `  ${t('tools.ui.regexGroups', { groups: m.groups.map((g) => g ?? '—').join(' / ') })}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
