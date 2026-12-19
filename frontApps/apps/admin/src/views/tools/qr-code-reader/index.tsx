import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import jsQR from 'jsqr'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '二维码解析',
  description: '上传图片解码二维码内容，本地解析不出浏览器。',
  keywords: ['二维码', '解析', '扫码', 'qrcode reader'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 二维码解析（W4）：jsQR + canvas，纯本地 */
export default defineComponent({
  name: 'ToolsQrCodeReader',
  setup() {
    const { t } = useI18n()
    // ---- 解码状态：识别结果 + 错误态 + 图片预览地址 ----
    const result = ref('')
    const error = ref('')
    const imageUrl = ref('')

    // ---- 解码交互：读取图片文件并识别二维码 ----
    const handleFile = (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      error.value = ''
      result.value = ''
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result ?? '')
        imageUrl.value = dataUrl
        const image = new Image()
        image.onload = () => {
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            error.value = t('tools.ui.qrCanvasFailed')
            return
          }
          ctx.drawImage(image, 0, 0)
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const code = jsQR(imageData.data, imageData.width, imageData.height)
          if (code?.data) {
            result.value = code.data
          } else {
            error.value = t('tools.ui.qrNoDetect')
          }
        }
        image.onerror = () => (error.value = t('tools.ui.qrImageLoadFailed'))
        image.src = dataUrl
      }
      reader.onerror = () => (error.value = t('tools.ui.csvReadFailed'))
      reader.readAsDataURL(file)
    }

    return () => (
      <ToolPageShell title={t('tools.item.qr-code-reader.title')} description={t('tools.item.qr-code-reader.desc')}>
        <div class="tool-plain__panel">
          <input type="file" class="csv-pane__file" accept="image/*" onChange={handleFile} />
          <div class="tool-plain__divider" />
          {error.value ? <div class="transform-pane__error" role="alert">{error.value}</div> : null}
          {imageUrl.value ? <img class="qr-pane__image" src={imageUrl.value} alt={t('tools.ui.qrUploadedImageAlt')} /> : null}
          {result.value ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.qrReadResult')}</span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={result.value} readonly autoSize={{ minRows: 2, maxRows: 8 }} />
                <Button type="primary" onClick={() => copyText(result.value, t('tools.ui.copiedQrResult'))}>
                  {t('tools.ui.copyShort')}
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
