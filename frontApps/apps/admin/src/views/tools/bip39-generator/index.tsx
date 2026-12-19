import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Radio } from '@pkg/ui'
import { generateMnemonic } from '@scure/bip39'
// bip39 2.4.0 的 exports 子路径带 .js 后缀（严格 exports 匹配）
import { wordlist } from '@scure/bip39/wordlists/english.js'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '助记词密码生成器',
  description: 'BIP39 助记词生成（12/15/18/21/24 词，128~256 位熵），本地 crypto 随机。',
  keywords: ['bip39', '助记词', 'mnemonic', '钱包'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Strength = 128 | 160 | 192 | 224 | 256

const STRENGTH_WORD_KEYS: Record<Strength, string> = {
  128: 'tools.ui.bip39Words12',
  160: 'tools.ui.bip39Words15',
  192: 'tools.ui.bip39Words18',
  224: 'tools.ui.bip39Words21',
  256: 'tools.ui.bip39Words24'
}

/** BIP39 助记词生成（W5）：@scure/bip39（含英文词表），展示序号便于抄写 */
export default defineComponent({
  name: 'ToolsBip39Generator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：助记词强度 + 生成结果 + 错误态 ----
    const strength = ref<Strength>(128)
    const mnemonic = ref('')
    const error = ref('')

    // ---- 派生计算：按强度生成助记词 ----
    const generate = () => {
      try {
        mnemonic.value = generateMnemonic(wordlist, strength.value)
        error.value = ''
      } catch (e) {
        error.value = (e as Error).message
      }
    }

    generate()

    return () => (
      <ToolPageShell title={t('tools.item.bip39-generator.title')} description={t('tools.item.bip39-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={strength.value}
              onChange={(e: { target: { value: Strength } }) => {
                strength.value = Number(e.target.value) as Strength
                generate()
              }}
            >
              {([128, 160, 192, 224, 256] as Strength[]).map((s) => (
                <Radio.Button key={s} value={s}>
                  {t(STRENGTH_WORD_KEYS[s])}（{t('tools.ui.bip39Entropy', { bits: s })}）
                </Radio.Button>
              ))}
            </Radio.Group>
            <Button onClick={generate}>{t('tools.ui.bip39Regenerate')}</Button>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : (
            <>
              <ol class="bip39-pane__list">
                {mnemonic.value.split(' ').map((word, i) => (
                  <li key={`${word}-${i}`} class="bip39-pane__word">
                    <span class="bip39-pane__index">{i + 1}</span>
                    {word}
                  </li>
                ))}
              </ol>
              <div class="transform-pane__actions">
                <Button type="primary" onClick={() => copyText(mnemonic.value, t('tools.ui.copiedMnemonic'))}>
                  {t('tools.ui.copyMnemonic')}
                </Button>
              </div>
              <p class="tool-plain__label">
                {t('tools.ui.bip39Warning')}
              </p>
            </>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
