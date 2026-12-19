import { defineComponent, computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber } from '@pkg/ui'
import { downloadDataUrl } from '../utils/download'
import QRCode from 'qrcode'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '二维码生成器',
  description: '文本/链接生成二维码，尺寸与边距可调，支持 PNG 下载，全程本地。',
  keywords: ['二维码', 'qrcode', '生成', '扫码'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 二维码生成器（W4）：qrcode 库本地渲染 canvas + PNG 下载 */
export default defineComponent({
  name: 'ToolsQrcodeGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 二维码输入：文本/尺寸/边距 + 生成结果与错误态 ----
    const text = ref('https://zandian.fight4beauty.com/tools')
    const size = ref(280)
    const margin = ref(2)
    const dataUrl = ref('')
    const error = ref('')

    // ---- 派生计算：二维码重绘（监听输入变化）+ 下载 ----
    const regenerate = async () => {
      if (!text.value.trim()) {
        dataUrl.value = ''
        error.value = ''
        return
      }
      try {
        dataUrl.value = await QRCode.toDataURL(text.value, {
          width: size.value,
          margin: margin.value,
          errorCorrectionLevel: 'M'
        })
        error.value = ''
      } catch (e) {
        error.value = (e as Error).message
        dataUrl.value = ''
      }
    }

    watch([text, size, margin], regenerate, { immediate: true })

    const download = () => {
      if (!dataUrl.value) return
      downloadDataUrl(dataUrl.value, `qrcode-${Date.now()}.png`)
    }

    return () => (
      <ToolPageShell title={t('tools.item.qrcode-generator.title')} description={t('tools.item.qrcode-generator.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.qrContent')}</span>
          <Input type="textarea"
            value={text.value}
            autoSize={{ minRows: 2, maxRows: 6 }}
            onChange={(e: { target: { value: string } }) => (text.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.qrSize')}</span>
              <InputNumber
                value={size.value}
                min={64}
                max={1024}
                step={16}
                precision={0}
                onChange={(v: number | string | null) => (size.value = Math.min(1024, Math.max(64, Math.floor(Number(v) || 280))))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.qrMargin')}</span>
              <InputNumber
                value={margin.value}
                min={0}
                max={8}
                precision={0}
                onChange={(v: number | string | null) => (margin.value = Math.min(8, Math.max(0, Math.floor(Number(v) ?? 2))))}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : dataUrl.value ? (
            <div class="qr-pane__result">
              <img class="qr-pane__image" src={dataUrl.value} alt={t('tools.ui.qrPreviewAlt')} />
              <Button type="primary" onClick={download}>{t('tools.ui.qrDownloadPng')}</Button>
            </div>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.qrHint')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
