import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, InputNumber, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import { formatFileSize } from '@pkg/utils'
import { downloadDataUrl } from '../utils/download'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: '图片压缩',
  description: '本地图片压缩：质量控制 + 尺寸缩放，压缩前后对比，数据不出浏览器。',
  keywords: ['图片压缩', '压缩', 'webp', '图片处理'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface CompressResult {
  originalSize: number
  compressedSize: number
  dataUrl: string
  width: number
  height: number
  format: string
}

/** 图片压缩（W4）：canvas 重绘 toDataURL(webp/jpeg)；FR-D8 全程本地 */
export default defineComponent({
  name: 'ToolsImageCompressor',
  setup() {
    // ---- 状态：压缩参数 / 源图 / 结果 / 忙碌态 ----
    const { t } = useI18n()
    const quality = ref(0.8)
    const maxWidth = ref(0) // 0 = 原尺寸
    const source = ref<{ url: string; size: number; name: string } | null>(null)
    const result = ref<CompressResult | null>(null)
    const busy = ref(false)

    let sourceImage: HTMLImageElement | null = null

    // ---- 交互：压缩 / 选文件 / 下载 ----
    const compress = () => {
      if (!sourceImage || !source.value) return
      const image = sourceImage
      const src = source.value
      busy.value = true
      // 重绘 + toDataURL 是同步重活：同 tick 内 busy true→false 会被合并，Button loading
      // 永不渲染且大图压缩冻结 UI。先让出一帧渲染 loading，再执行压缩。
      requestAnimationFrame(() => {
        setTimeout(() => {
          const scale = maxWidth.value > 0 && image.width > maxWidth.value
            ? maxWidth.value / image.width
            : 1
          const width = Math.round(image.width * scale)
          const height = Math.round(image.height * scale)
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            busy.value = false
            return
          }
          ctx.drawImage(image, 0, 0, width, height)
          // PNG 透明图用 webp 保 alpha；其余同 webp
          const dataUrl = canvas.toDataURL('image/webp', quality.value)
          const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
          result.value = {
            originalSize: src.size,
            compressedSize: Math.round(base64.length * 0.75),
            dataUrl,
            width,
            height,
            format: 'WebP'
          }
          busy.value = false
        }, 0)
      })
    }

    const handleFile = (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      result.value = null
      const reader = new FileReader()
      reader.onload = () => {
        const url = String(reader.result ?? '')
        source.value = { url, size: file.size, name: file.name }
        const image = new Image()
        image.onload = () => {
          sourceImage = image
          compress()
        }
        image.src = url
      }
      reader.readAsDataURL(file)
    }

    const download = () => {
      if (!result.value || !source.value) return
      downloadDataUrl(
        result.value.dataUrl,
        source.value.name.replace(/\.[^.]*$/, '') + '-compressed.webp',
      )
    }

    // ---- 渲染：参数区 + 原图/结果对比 + 下载 ----
    return () => (
      <ToolPageShell title={t('tools.item.image-compressor.title')} description={t('tools.item.image-compressor.desc')}>
        <div class="tool-plain__panel">
          <input type="file" class="csv-pane__file" accept="image/*" onChange={handleFile} />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.imageQuality')}</span>
              <InputNumber value={quality.value} min={0.1} max={1} step={0.05}
                onChange={(v: number | string | null) => (quality.value = Math.min(1, Math.max(0.1, Number(v) || 0.8)))} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.imageMaxWidth')}</span>
              <InputNumber value={maxWidth.value} min={0} max={10000} precision={0} step={100}
                onChange={(v: number | string | null) => (maxWidth.value = Math.max(0, Math.floor(Number(v) || 0)))} />
            </div>
            <Button type="primary" disabled={!source.value} loading={busy.value} onClick={compress}>
              {t('tools.ui.imageRecompress')}
            </Button>
          </div>
          {result.value && source.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="tool-plain__controls">
                <Tag>{t('tools.ui.imageOriginal', { size: formatFileSize(result.value.originalSize) })}</Tag>
                <Tag color={result.value.compressedSize < result.value.originalSize ? 'green' : 'red'}>
                  {t('tools.ui.imageCompressed', { size: formatFileSize(result.value.compressedSize) })}（
                  {result.value.compressedSize < result.value.originalSize
                    ? t('tools.ui.imageSaved', { percent: ((1 - result.value.compressedSize / result.value.originalSize) * 100).toFixed(1) })
                    : t('tools.ui.imageLarger')}
                  ）
                </Tag>
                <Tag>{result.value.width}×{result.value.height} · {result.value.format}</Tag>
              </div>
              <div class="tool-plain__divider" />
              <div class="svg-pane__preview">
                <img src={result.value.dataUrl} alt={t('tools.ui.imagePreviewAlt')} />
              </div>
              <div class="tool-plain__divider" />
              <Button type="primary" onClick={download}>{t('tools.ui.imageDownloadWebp')}</Button>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
