import { defineComponent, ref, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input, Radio } from '@pkg/ui'
import { downloadDataUrl } from '../utils/download'
import QRCode from 'qrcode'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { buildWifiPayload } from '../utils/qrPayloads'

export const routeMeta: RouteMeta = {
  title: 'WiFi 二维码',
  description: 'SSID/密码/加密方式生成扫码即连的 WiFi 二维码，全程本地。',
  keywords: ['wifi', '二维码', '扫码连网', '无线'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** WiFi 二维码（W4）：payload 内核见 utils/qrPayloads.ts（WIFI: 标准格式） */
export default defineComponent({
  name: 'ToolsWifiQrcodeGenerator',
  setup() {
    // ---- 输入状态：WiFi 名称 / 密码 / 加密方式 / 隐藏 ----
    const { t } = useI18n()
    const ssid = ref('')
    const password = ref('')
    const encryption = ref<'WPA' | 'WEP' | 'nopass'>('WPA')
    const hidden = ref(false)
    const dataUrl = ref('')
    const error = ref('')

    // 构造副作用（写 error）放 watchEffect：computed 内写 ref 属规则禁止的反模式
    const payload = ref('')
    watchEffect(() => {
      try {
        payload.value = buildWifiPayload({
          ssid: ssid.value,
          password: password.value,
          encryption: encryption.value,
          hidden: hidden.value
        })
        error.value = ''
      } catch (e) {
        payload.value = ''
        error.value = (e as Error).message
      }
    })

    // ---- 二维码生成：watch payload 异步出图 + 下载 ----
    watch(payload, async (value) => {
      if (!value) {
        dataUrl.value = ''
        return
      }
      dataUrl.value = await QRCode.toDataURL(value, { width: 280, margin: 2, errorCorrectionLevel: 'M' })
    })

    const download = () => {
      if (!dataUrl.value) return
      downloadDataUrl(dataUrl.value, `wifi-${ssid.value || 'qrcode'}.png`)
    }

    return () => (
      <ToolPageShell title={t('tools.item.wifi-qrcode-generator.title')} description={t('tools.item.wifi-qrcode-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.wifiSsid')}</span>
              <Input
                value={ssid.value}
                placeholder={t('tools.ui.wifiSsidPlaceholder')}
                onChange={(e: { target: { value: string } }) => (ssid.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.wifiPassword')}</span>
              <Input
                value={password.value}
                disabled={encryption.value === 'nopass'}
                placeholder={t('tools.ui.wifiPassword')}
                onChange={(e: { target: { value: string } }) => (password.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Radio.Group
              value={encryption.value}
              onChange={(e: { target: { value: 'WPA' | 'WEP' | 'nopass' } }) => (encryption.value = e.target.value)}
            >
              <Radio.Button value="WPA">WPA/WPA2</Radio.Button>
              <Radio.Button value="WEP">WEP</Radio.Button>
              <Radio.Button value="nopass">{t('tools.ui.wifiNoPassword')}</Radio.Button>
            </Radio.Group>
            <Checkbox checked={hidden.value} onChange={(e: { target: { checked: boolean } }) => (hidden.value = e.target.checked)}>
              {t('tools.ui.wifiHidden')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : payload.value ? (
            <div class="qr-pane__result">
              <img class="qr-pane__image" src={dataUrl.value} alt={t('tools.ui.wifiPreviewAlt')} />
              <div class="tool-plain__actions">
                <Button type="primary" onClick={download}>{t('tools.ui.qrDownloadPng')}</Button>
                <Button onClick={() => copyText(payload.value, t('tools.ui.copiedWifi'))}>{t('tools.ui.wifiCopyPayload')}</Button>
              </div>
            </div>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.wifiHint')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
