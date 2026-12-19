import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber } from '@pkg/ui'
import { downloadText } from '../utils/download'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { buildSvgPlaceholder, svgToDataUrl } from '../utils/svgPlaceholder'

export const routeMeta: RouteMeta = {
  title: '图片占位符生成器',
  description: '自定义宽高、文字、配色生成 SVG 占位图，复制 SVG / Base64 或下载。',
  keywords: ['占位图', 'svg', 'placeholder', '图片'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** SVG 占位图（W4），内核见 utils/svgPlaceholder.ts */
export default defineComponent({
  name: 'ToolsSvgPlaceholderGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：占位图尺寸/文本/背景色/文字色 ----
    const width = ref(400)
    const height = ref(240)
    const text = ref('')
    const bgColor = ref('#e8ebf5')
    const textColor = ref('#4f6ef7')

    // ---- 派生计算：SVG 文本生成 + DataURL 转换 + 下载 ----
    const svg = computed(() => buildSvgPlaceholder({ width: width.value, height: height.value, text: text.value, bgColor: bgColor.value, textColor: textColor.value }))
    const dataUrl = computed(() => svgToDataUrl(svg.value))

    const download = () => {
      downloadText(svg.value, `placeholder-${width.value}x${height.value}.svg`, 'image/svg+xml')
    }

    return () => (
      <ToolPageShell title={t('tools.item.svg-placeholder-generator.title')} description={t('tools.item.svg-placeholder-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.svgWidth')}</span>
              <InputNumber value={width.value} min={1} max={8000} precision={0}
                onChange={(v: number | string | null) => (width.value = Math.min(8000, Math.max(1, Math.floor(Number(v) || 400))))} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.svgHeight')}</span>
              <InputNumber value={height.value} min={1} max={8000} precision={0}
                onChange={(v: number | string | null) => (height.value = Math.min(8000, Math.max(1, Math.floor(Number(v) || 240))))} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.svgText')}</span>
              <Input value={text.value} placeholder={t('tools.ui.svgTextPlaceholder')}
                onChange={(e: { target: { value: string } }) => (text.value = e.target.value)} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.svgBgColor')}</span>
              <Input value={bgColor.value} onChange={(e: { target: { value: string } }) => (bgColor.value = e.target.value)} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.svgTextColor')}</span>
              <Input value={textColor.value} onChange={(e: { target: { value: string } }) => (textColor.value = e.target.value)} />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <div class="svg-pane__preview">
            <img src={dataUrl.value} alt={t('tools.ui.svgPreviewAlt')} />
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Button type="primary" onClick={() => copyText(svg.value, t('tools.ui.copiedSvg'))}>{t('tools.ui.copySvg')}</Button>
            <Button onClick={() => copyText(dataUrl.value, t('tools.ui.copiedBase64'))}>{t('tools.ui.copyBase64')}</Button>
            <Button onClick={download}>{t('tools.ui.downloadSvg')}</Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
