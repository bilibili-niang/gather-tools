import { defineComponent, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Select } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { computeHmac, type HmacAlgorithm } from '../utils/securityUtils'

export const routeMeta: RouteMeta = {
  title: 'HMAC 校验码生成器',
  description: '输入消息与密钥生成 HMAC 签名，支持 SHA-1/256/384/512 四种算法。',
  keywords: ['hmac', '签名', '校验码', '密钥'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const ALGORITHM_OPTIONS: { label: string; value: HmacAlgorithm }[] = [
  { label: 'SHA-1', value: 'SHA-1' },
  { label: 'SHA-256', value: 'SHA-256' },
  { label: 'SHA-384', value: 'SHA-384' },
  { label: 'SHA-512', value: 'SHA-512' }
]

/** HMAC 生成器（W2）：消息 + 密钥 + 算法 → hex 签名，内核见 utils/securityUtils.ts */
export default defineComponent({
  name: 'ToolsHmacGenerator',
  setup() {
    // ---- 输入状态：消息 / 密钥 / 算法 / 结果（watch 触发重算）----
    const { t } = useI18n()
    const message = ref('')
    const secret = ref('')
    const algorithm = ref<HmacAlgorithm>('SHA-256')
    const result = ref('')
    const error = ref('')

    let sequence = 0
    // ---- 计算：异步 HMAC（带序号防竞态）+ watch 自动重算 ----
    const recompute = async () => {
      const ticket = ++sequence
      if (!message.value && !secret.value) {
        result.value = ''
        error.value = ''
        return
      }
      try {
        const value = await computeHmac(message.value, secret.value, algorithm.value)
        if (ticket !== sequence) return
        result.value = value
        error.value = ''
      } catch (e) {
        if (ticket !== sequence) return
        result.value = ''
        error.value = (e as Error).message
      }
    }

    watch([message, secret, algorithm], recompute, { immediate: true })

    return () => (
      <ToolPageShell title={t('tools.item.hmac-generator.title')} description={t('tools.item.hmac-generator.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.hmacMessage')}</span>
          <Input type="textarea"
            value={message.value}
            placeholder={t('tools.ui.hmacMessagePlaceholder')}
            autoSize={{ minRows: 4, maxRows: 8 }}
            onChange={(e: { target: { value: string } }) => (message.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.secretKey')}</span>
              <Input
                value={secret.value}
                placeholder={t('tools.ui.hmacKeyPlaceholder')}
                onChange={(e: { target: { value: string } }) => (secret.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.hmacAlgorithm')}</span>
              <Select
                value={algorithm.value}
                options={ALGORITHM_OPTIONS}
                class="unit-pane__select"
                onChange={(v: HmacAlgorithm) => (algorithm.value = v)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : (
            <div class="tool-plain__result">
              <span class="tool-plain__label">{t('tools.ui.hmacResult')}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={result.value} readonly autoSize={{ minRows: 2, maxRows: 4 }} />
                <Button
                  type="primary"
                  disabled={!result.value}
                  onClick={() => copyText(result.value, t('tools.ui.copiedHmac'))}
                >
                  {t('tools.ui.copyShort')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
