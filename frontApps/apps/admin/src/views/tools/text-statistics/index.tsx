import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { analyzeText, cleanText } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '文本统计',
  description: '字数、字符、行数、段落、字节统计，附文本清洗（去控制符/空白/重复行）。',
  keywords: ['字数', '统计', '文本清洗', '字符数'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 文本统计（W3），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsTextStatistics',
  setup() {
    // ---- 输入状态：文本 + 清洗选项（去控制符/空格/重复行）----
    const { t } = useI18n()
    const input = ref('')
    const stripControl = ref(false)
    const stripSpaces = ref(false)
    const dedupeLines = ref(false)

    // ---- 派生计算：文本清洗 / 统计 / 展示行 ----
    const cleaned = computed(() =>
      cleanText(input.value, {
        stripControl: stripControl.value,
        stripSpaces: stripSpaces.value,
        dedupeLines: dedupeLines.value
      })
    )

    const stats = computed(() => analyzeText(cleaned.value))

    const rows = computed(() => [
      { label: t('tools.ui.statCharsWithSpace'), value: stats.value.characters.toLocaleString('zh-CN') },
      { label: t('tools.ui.statCharsNoSpace'), value: stats.value.charactersNoSpaces.toLocaleString('zh-CN') },
      { label: t('tools.ui.statWords'), value: stats.value.words.toLocaleString('zh-CN') },
      { label: t('tools.ui.statCJK'), value: stats.value.cjkCharacters.toLocaleString('zh-CN') },
      { label: t('tools.ui.statLines'), value: String(stats.value.lines) },
      { label: t('tools.ui.statParagraphs'), value: String(stats.value.paragraphs) },
      { label: t('tools.ui.statSentences'), value: String(stats.value.sentences) },
      { label: t('tools.ui.statBytes'), value: stats.value.bytes.toLocaleString('zh-CN') }
    ])

    return () => (
      <ToolPageShell title={t('tools.item.text-statistics.title')} description={t('tools.item.text-statistics.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.inputLabel')}</span>
          <Input type="textarea"
            value={input.value}
            autoSize={{ minRows: 6, maxRows: 16 }}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.cleanOptions')}</span>
          <div class="tool-plain__controls">
            <Checkbox
              checked={stripControl.value}
              onChange={(e: { target: { checked: boolean } }) => (stripControl.value = e.target.checked)}
            >
              {t('tools.ui.cleanControl')}
            </Checkbox>
            <Checkbox
              checked={stripSpaces.value}
              onChange={(e: { target: { checked: boolean } }) => (stripSpaces.value = e.target.checked)}
            >
              {t('tools.ui.cleanWhitespace')}
            </Checkbox>
            <Checkbox
              checked={dedupeLines.value}
              onChange={(e: { target: { checked: boolean } }) => (dedupeLines.value = e.target.checked)}
            >
              {t('tools.ui.cleanDupLines')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          <div class="unit-pane__grid">
            {rows.value.map((row) => (
              <button
                key={row.label}
                class="unit-pane__row"
                onClick={() => copyText(row.value, t('tools.ui.copiedLabel', { label: row.label }))}
              >
                <span class="unit-pane__row-name">{row.label}</span>
                <span class="unit-pane__row-value">{row.value}</span>
              </button>
            ))}
          </div>
          {cleaned.value !== input.value ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.cleanedText')}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={cleaned.value} readonly autoSize={{ minRows: 4, maxRows: 10 }} />
                <Button onClick={() => copyText(cleaned.value, t('tools.ui.copiedCleaned'))}>{t('tools.ui.copyShort')}</Button>
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
