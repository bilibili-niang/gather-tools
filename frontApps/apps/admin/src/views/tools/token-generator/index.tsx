import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input, InputNumber } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { buildTokenAlphabet, generateToken, type TokenCharset } from '../utils/securityUtils'

export const routeMeta: RouteMeta = {
  title: '令牌生成器',
  description: '本地 crypto 生成随机安全令牌，长度与字符集可调，支持批量。',
  keywords: ['令牌', 'token', '随机字符串', '密码生成'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 令牌生成器（W2）：长度 + 字符集 + 数量，内核见 utils/securityUtils.ts */
export default defineComponent({
  name: 'ToolsTokenGenerator',
  setup() {
    // ---- 输入状态：长度 / 数量 / 字符集 / 随机种子 ----
    const { t } = useI18n()
    const length = ref(32)
    const count = ref(5)
    const charset = ref<TokenCharset>({ digits: true, lowercase: true, uppercase: true, symbols: false })
    const seed = ref(0)

    // ---- 派生计算：参数校验 / 令牌生成 / 拼接输出 ----
    const error = computed(() => {
      try {
        buildTokenAlphabet(charset.value)
        return ''
      } catch (e) {
        return (e as Error).message
      }
    })

    const tokens = computed<string[]>(() => {
      void seed.value
      if (error.value) return []
      const alphabet = buildTokenAlphabet(charset.value)
      return Array.from({ length: count.value }, () => generateToken(length.value, alphabet))
    })
    const joined = computed(() => tokens.value.join('\n'))

    return () => (
      <ToolPageShell title={t('tools.item.token-generator.title')} description={t('tools.item.token-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.tokenLength')}</span>
              <InputNumber
                value={length.value}
                min={4}
                max={128}
                precision={0}
                onChange={(v: number | string | null) =>
                  (length.value = Math.min(128, Math.max(4, Math.floor(Number(v) || 4))))
                }
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.tokenCount')}</span>
              <InputNumber
                value={count.value}
                min={1}
                max={100}
                precision={0}
                onChange={(v: number | string | null) =>
                  (count.value = Math.min(100, Math.max(1, Math.floor(Number(v) || 1))))
                }
              />
            </div>
            <Button onClick={() => (seed.value += 1)}>{t('tools.ui.refresh')}</Button>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.tokenCharset')}</span>
          <div class="tool-plain__controls">
            {([
              ['digits', t('tools.ui.tokenDigits')],
              ['lowercase', t('tools.ui.tokenLower')],
              ['uppercase', t('tools.ui.tokenUpper')],
              ['symbols', t('tools.ui.tokenSymbols')]
            ] as [keyof TokenCharset, string][]).map(([key, label]) => (
              <Checkbox
                key={key}
                checked={charset.value[key]}
                onChange={(e: { target: { checked: boolean } }) => (charset.value = { ...charset.value, [key]: e.target.checked })}
              >
                {label}
              </Checkbox>
            ))}
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : (
            <div class="tool-plain__result">
              <span class="tool-plain__label">{t('tools.ui.tokenResults', { count: tokens.value.length })}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea"
                  value={joined.value}
                  readonly
                  autoSize={{ minRows: Math.min(8, tokens.value.length) }}
                />
                <Button type="primary" onClick={() => copyText(joined.value, t('tools.ui.copiedAllTokens'))}>
                  {t('tools.ui.copyAll')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
