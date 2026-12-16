import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { analyzePasswordStrength, generateStrongPassword } from '../utils/cryptoTools'

export const routeMeta: RouteMeta = {
  title: '密码强度分析仪',
  description: '密码强度分析（熵估算 + 弱模式检测）与一键生成强密码，本地分析。',
  keywords: ['密码', '强度', '弱密码', '生成密码'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 密码强度分析（W5），内核见 utils/cryptoTools.ts；强度条为本地实现（@pkg/ui 无 Progress 封装） */
export default defineComponent({
  name: 'ToolsPasswordStrengthAnalyser',
  setup() {
    const { t } = useI18n()
    const password = ref('')

    const analysis = computed(() => analyzePasswordStrength(password.value))

    const generate = () => {
      password.value = generateStrongPassword(16)
    }

    return () => (
      <ToolPageShell title={t('tools.item.password-strength-analyser.title')} description={t('tools.item.password-strength-analyser.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.pwdPassword')}</span>
          <Input
            value={password.value}
            placeholder={t('tools.ui.pwdPlaceholder')}
            onChange={(e: { target: { value: string } }) => (password.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {password.value ? (
            <>
              <div class="pwd-pane__meter">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    class={`pwd-pane__seg pwd-pane__seg--${analysis.value.score > i ? `on-${analysis.value.score}` : 'off'}`}
                  />
                ))}
              </div>
              <span class="pwd-pane__label">
                {t('tools.ui.pwdStrength', { label: analysis.value.label, score: analysis.value.score, bits: analysis.value.entropyBits })}
              </span>
              {analysis.value.issues.length ? (
                <>
                  <div class="tool-plain__divider" />
                  <span class="tool-plain__label">{t('tools.ui.pwdIssues')}</span>
                  <ul class="pwd-pane__issues">
                    {analysis.value.issues.map((issue) => (
                      <li key={issue}>{issue}</li>
                    ))}
                  </ul>
                </>
              ) : null}
            </>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.pwdHint')}</p>
          )}
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Button type="primary" onClick={generate}>{t('tools.ui.pwdGenerate')}</Button>
            <Button disabled={!password.value} onClick={() => copyText(password.value, t('tools.ui.copiedPassword'))}>{t('tools.ui.pwdCopyCurrent')}</Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
