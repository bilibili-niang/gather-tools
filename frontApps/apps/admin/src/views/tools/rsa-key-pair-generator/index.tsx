import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { generateRsaKeyPair, type RsaKeyPair } from '../utils/cryptoTools'

export const routeMeta: RouteMeta = {
  title: 'RSA 加密密钥生成',
  description: '本地生成 RSA 公私钥对（2048/3072/4096 位），PEM 格式导出。',
  keywords: ['rsa', '公钥', '私钥', '密钥对', 'pem'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** RSA 密钥对生成（W5），内核见 utils/cryptoTools.ts（WebCrypto） */
export default defineComponent({
  name: 'ToolsRsaKeyPairGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：密钥位数 + 密钥对结果 + 生成中/错误态 ----
    const bits = ref<2048 | 3072 | 4096>(2048)
    const keyPair = ref<RsaKeyPair | null>(null)
    const busy = ref(false)
    const error = ref('')

    // ---- 密钥生成：按位数异步生成 RSA 密钥对 ----
    const generate = async () => {
      busy.value = true
      error.value = ''
      try {
        keyPair.value = await generateRsaKeyPair(bits.value)
      } catch (e) {
        error.value = (e as Error).message
      } finally {
        busy.value = false
      }
    }

    return () => (
      <ToolPageShell title={t('tools.item.rsa-key-pair-generator.title')} description={t('tools.item.rsa-key-pair-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={bits.value}
              onChange={(e: { target: { value: 2048 | 3072 | 4096 } }) => (bits.value = Number(e.target.value) as 2048 | 3072 | 4096)}
            >
              <Radio.Button value={2048}>{t('tools.ui.rsaBits', { bits: 2048 })}</Radio.Button>
              <Radio.Button value={3072}>{t('tools.ui.rsaBits', { bits: 3072 })}</Radio.Button>
              <Radio.Button value={4096}>{t('tools.ui.rsaBits', { bits: 4096 })}</Radio.Button>
            </Radio.Group>
            <Button type="primary" loading={busy.value} onClick={generate}>{t('tools.ui.rsaGenerate')}</Button>
          </div>
          {error.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="transform-pane__error" role="alert">{error.value}</div>
            </>
          ) : keyPair.value ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.rsaPublicKey', { bits: keyPair.value.bits })}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={keyPair.value.publicKeyPem} readonly autoSize={{ minRows: 4, maxRows: 8 }} />
                <Button onClick={() => copyText(keyPair.value?.publicKeyPem ?? '', t('tools.ui.copiedPublicKey'))}>{t('tools.ui.copyShort')}</Button>
              </div>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.rsaPrivateKey')}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={keyPair.value.privateKeyPem} readonly autoSize={{ minRows: 6, maxRows: 12 }} />
                <Button onClick={() => copyText(keyPair.value?.privateKeyPem ?? '', t('tools.ui.copiedPrivateKey'))}>{t('tools.ui.copyShort')}</Button>
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
