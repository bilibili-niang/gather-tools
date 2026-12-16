import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { amountToChineseWords } from '../utils/chineseText'

export const routeMeta: RouteMeta = {
  title: '金额大写转换',
  description: '人民币金额转中文大写（壹贰叁…元角分整），按央行规范处理零的补省。',
  keywords: ['金额大写', '人民币', '大写金额', '发票'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 金额大写（W3），内核见 utils/chineseText.ts */
export default defineComponent({
  name: 'ToolsAmountToWords',
  setup() {
    const { t } = useI18n()
    const input = ref('12345.67')

    const result = computed(() => {
      if (!input.value.trim()) return { ok: true as const, text: '' }
      try {
        return { ok: true as const, text: amountToChineseWords(input.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.amount-to-words.title')} description={t('tools.item.amount-to-words.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.amountLabel')}</span>
          <Input
            value={input.value}
            placeholder={t('tools.ui.amountPlaceholder')}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <div class="tool-plain__result">
              <span class="tool-plain__label">{t('tools.ui.amountUpper')}</span>
              <div class="tool-plain__result-row">
                <Input value={result.value.text} readonly onChange={() => {}} />
                <Button
                  type="primary"
                  disabled={!result.value.text}
                  onClick={() => copyText(result.value.ok ? result.value.text : '', t('tools.ui.amountCopied'))}
                >
                  {t('tools.ui.copyShort')}
                </Button>
              </div>
            </div>
          )}
          <p class="tool-plain__label">{t('tools.ui.amountRule')}</p>
        </div>
      </ToolPageShell>
    )
  }
})
