import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Select } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { CASE_MODES, convertCase, type CaseMode } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '大小写转换器',
  description: '大小写、驼峰、下划线、短横线等 8 种命名风格一次转换。',
  keywords: ['大小写', '驼峰', 'camel', 'snake', 'kebab', '命名'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 大小写转换器（W3）：全模式并列输出，内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsCaseConverter',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：待转换文本 + 目标命名风格 ----
    const input = ref('hello world example')
    const mode = ref<CaseMode>('camel')

    // ---- 派生计算：单种风格转换 + 全部风格一览 ----
    const single = computed(() => {
      if (!input.value.trim()) return ''
      try {
        return convertCase(input.value, mode.value)
      } catch {
        return ''
      }
    })

    const all = computed(() =>
      CASE_MODES.map((m) => ({
        label: t(m.labelKey),
        value: input.value.trim() ? convertCase(input.value, m.value) : ''
      }))
    )

    return () => (
      <ToolPageShell title={t('tools.item.case-converter.title')} description={t('tools.item.case-converter.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.inputLabel')}</span>
          <Input
            value={input.value}
            placeholder={t('tools.ui.caseInputPlaceholder')}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.caseSingleMode')}</span>
              <Select
                value={mode.value}
                options={CASE_MODES.map((m) => ({ label: t(m.labelKey), value: m.value }))}
                class="unit-pane__select"
                onChange={(v: CaseMode) => (mode.value = v)}
              />
            </div>
            <Button type="primary" disabled={!single.value} onClick={() => copyText(single.value, t('tools.ui.copiedResult'))}>
              {t('tools.ui.caseCopySelected')}
            </Button>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.caseAllFormats')}</span>
          <div class="unit-pane__grid">
            {all.value.map((row) => (
              <button
                key={row.label}
                class="unit-pane__row"
                disabled={!row.value}
                onClick={() => copyText(row.value, t('tools.ui.copiedUnit', { name: row.label }))}
              >
                <span class="unit-pane__row-name">{row.label}</span>
                <span class="unit-pane__row-value">{row.value || '—'}</span>
              </button>
            ))}
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
