import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { aesDecrypt, aesEncrypt } from '../utils/cryptoTools'

export const routeMeta: RouteMeta = {
  title: '加密/解密文本',
  description: 'AES-256-GCM 对称加解密（PBKDF2 派生密钥），全程本地不联网。',
  keywords: ['加密', '解密', 'aes', '对称加密'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Mode = 'encrypt' | 'decrypt'

/** AES 加解密（W5），内核见 utils/cryptoTools.ts（WebCrypto AES-GCM） */
export default defineComponent({
  name: 'ToolsEncryption',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：加密/解密模式 + 明文 + 密钥 ----
    const mode = ref<Mode>('encrypt')
    const text = ref('')
    const secret = ref('')
    const output = ref('')
    const error = ref('')
    const busy = ref(false)

    // ---- 加解密执行：按模式处理文本（异步）+ 输出/错误态 ----
    const run = async () => {
      error.value = ''
      output.value = ''
      busy.value = true
      try {
        output.value = mode.value === 'encrypt'
          ? await aesEncrypt(text.value, secret.value)
          : await aesDecrypt(text.value, secret.value)
      } catch (e) {
        error.value = (e as Error).message
      } finally {
        busy.value = false
      }
    }

    return () => (
      <ToolPageShell title={t('tools.item.encryption.title')} description={t('tools.item.encryption.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={mode.value}
              onChange={(e: { target: { value: Mode } }) => (mode.value = e.target.value)}
            >
              <Radio.Button value="encrypt">{t('tools.ui.encrypt')}</Radio.Button>
              <Radio.Button value="decrypt">{t('tools.ui.decrypt')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{mode.value === 'encrypt' ? t('tools.ui.bcryptPlaintext') : t('tools.ui.ciphertextLabel')}</span>
          <Input type="textarea"
            value={text.value}
            autoSize={{ minRows: 4, maxRows: 10 }}
            onChange={(e: { target: { value: string } }) => (text.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.secretKey')}</span>
          <Input
            value={secret.value}
            type="password"
            placeholder={t('tools.ui.secretPlaceholder')}
            onChange={(e: { target: { value: string } }) => (secret.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Button type="primary" loading={busy.value} onClick={run}>
              {mode.value === 'encrypt' ? t('tools.ui.encrypt') : t('tools.ui.decrypt')}
            </Button>
          </div>
          {error.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="transform-pane__error" role="alert">{error.value}</div>
            </>
          ) : output.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="tool-plain__result-row">
                <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 3, maxRows: 8 }} />
                <Button type="primary" onClick={() => copyText(output.value, t('tools.ui.copiedResult'))}>{t('tools.ui.copyShort')}</Button>
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
