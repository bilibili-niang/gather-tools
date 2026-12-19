import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { validateIban } from '../utils/lookupTables'

export const routeMeta: RouteMeta = {
  title: '国际银行账号校验',
  description: 'IBAN 校验与解析：国家识别、长度规范、mod-97 校验位、格式化展示。',
  keywords: ['iban', '银行账号', '校验', '国际转账'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** IBAN 校验（W5），内核见 utils/lookupTables.ts（ISO 13616 mod-97） */
export default defineComponent({
  name: 'ToolsIbanValidatorAndParser',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：待校验解析的 IBAN 账号 ----
    const input = ref('DE89 3704 0044 0532 0130 00')

    // ---- 派生计算：IBAN 校验与结构解析 ----
    const result = computed(() => {
      if (!input.value.trim()) return null
      return validateIban(input.value)
    })

    return () => (
      <ToolPageShell title={t('tools.item.iban-validator-and-parser.title')} description={t('tools.item.iban-validator-and-parser.desc')}>
        <div class="tool-plain__panel">
          <Input
            value={input.value}
            placeholder={t('tools.ui.ibanPlaceholder')}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value ? (
            <p class="tool-plain__label">{t('tools.ui.ibanHint')}</p>
          ) : (
            <>
              <div class="tool-plain__controls">
                <Tag color={result.value.valid ? 'green' : 'red'}>
                  {result.value.valid ? t('tools.ui.ibanValid') : t('tools.ui.ibanInvalid')}
                </Tag>
                {result.value.countryCode ? <Tag>{result.value.countryName}（{result.value.countryCode}）</Tag> : null}
                <Tag color={result.value.mod97Ok ? 'green' : undefined}>
                  {t('tools.ui.ibanMod97', { result: result.value.mod97Ok ? t('tools.ui.ibanPass') : t('tools.ui.ibanFail') })}
                </Tag>
                <Tag color={result.value.lengthOk ? 'green' : undefined}>
                  {t('tools.ui.ibanLength', { result: result.value.lengthOk ? t('tools.ui.ibanOk') : t('tools.ui.ibanMismatch') })}
                </Tag>
              </div>
              <div class="tool-plain__divider" />
              <div class="unit-pane__grid">
                <div class="unit-pane__row-static unit-pane__row--wide">
                  <span class="unit-pane__row-name">{t('tools.ui.ibanFormatted')}</span>
                  <span class="unit-pane__row-value">{result.value.formatted}</span>
                </div>
                <div class="unit-pane__row-static">
                  <span class="unit-pane__row-name">{t('tools.ui.ibanCountryCode')}</span>
                  <span class="unit-pane__row-value">{result.value.countryCode}</span>
                </div>
                <div class="unit-pane__row-static">
                  <span class="unit-pane__row-name">{t('tools.ui.ibanCheckDigits')}</span>
                  <span class="unit-pane__row-value">{result.value.checkDigits}</span>
                </div>
              </div>
              {result.value.issues.length ? (
                <>
                  <div class="tool-plain__divider" />
                  <ul class="pwd-pane__issues">
                    {result.value.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
