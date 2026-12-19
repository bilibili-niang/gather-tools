import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Radio, Select } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'
import { copyText } from '@pkg/utils'
import { generateTotp } from '../utils/cryptoTools'

export const routeMeta: RouteMeta = {
  title: '动态密码生成器',
  description: 'TOTP 动态口令（RFC 6238）：base32 密钥 → 6/8 位滚动码，多算法可选。',
  keywords: ['totp', 'otp', '动态密码', '两步验证', '2fa'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const DIGIT_OPTIONS = [
  { labelKey: 'tools.ui.otpDigits6', value: '6' },
  { labelKey: 'tools.ui.otpDigits8', value: '8' }
]

const ALGORITHM_OPTIONS = [
  { labelKey: 'tools.ui.otpSha1', value: 'SHA-1' },
  { labelKey: 'tools.ui.otpSha256', value: 'SHA-256' },
  { labelKey: 'tools.ui.otpSha512', value: 'SHA-512' }
]

/** TOTP 生成器（W5），内核见 utils/cryptoTools.ts（RFC 6238） */
export default defineComponent({
  name: 'ToolsOtpGenerator',
  setup() {
    // ---- 输入状态：密钥 / 位数 / 算法 / 倒计时 ----
    const { t } = useI18n()
    const secret = ref('JBSWY3DPEHPK3PXP')
    const digits = ref<'6' | '8'>('6')
    const algorithm = ref<'SHA-1' | 'SHA-256' | 'SHA-512'>('SHA-1')
    const code = ref('')
    const secondsRemaining = ref(0)
    const error = ref('')
    let timer = 0

    // ---- 倒计时：定时重算 OTP（TOTP 周期）+ 派生下拉选项 ----
    const tick = async () => {
      if (!secret.value.trim()) {
        code.value = ''
        error.value = ''
        return
      }
      try {
        const result = await generateTotp({
          secret: secret.value,
          digits: Number(digits.value) as 6 | 8,
          period: 30,
          algorithm: algorithm.value
        })
        code.value = result.code
        secondsRemaining.value = result.secondsRemaining
        error.value = ''
      } catch (e) {
        code.value = ''
        error.value = (e as Error).message
      }
    }

    onMounted(() => {
      void tick()
      timer = window.setInterval(tick, 1000)
    })
    onBeforeUnmount(() => window.clearInterval(timer))

    const withLabels = (opts: Array<{ labelKey: string; value: string }>) =>
      opts.map((o) => ({ label: t(o.labelKey), value: o.value }))

    return () => (
      <ToolPageShell title={t('tools.item.otp-generator.title')} description={t('tools.item.otp-generator.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.otpSecret')}</span>
          <Input
            value={secret.value}
            placeholder={t('tools.ui.otpSecretPlaceholder')}
            onChange={(e: { target: { value: string } }) => (secret.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.otpDigits')}</span>
              <Select value={digits.value} options={withLabels(DIGIT_OPTIONS)} class="unit-pane__select"
                onChange={(v: string) => (digits.value = v as '6' | '8')} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.otpAlgorithm')}</span>
              <Select value={algorithm.value} options={withLabels(ALGORITHM_OPTIONS)} class="unit-pane__select"
                onChange={(v: 'SHA-1' | 'SHA-256' | 'SHA-512') => (algorithm.value = v)} />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : code.value ? (
            <div class="otp-pane__result">
              <button
                class="tool-plain__big-number otp-pane__code"
                onClick={() => copyText(code.value, t('tools.ui.copiedOtp'))}
              >
                {code.value}
              </button>
              <span class="pwd-pane__label">{t('tools.ui.otpRefreshIn', { seconds: secondsRemaining.value })}</span>
              <Button onClick={() => copyText(code.value, t('tools.ui.copiedOtp'))}>{t('tools.ui.otpCopyCode')}</Button>
            </div>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.otpHint')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
