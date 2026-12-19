import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'
import { copyText } from '@pkg/utils'
import { buildOgMeta } from '../utils/formatTools'

export const routeMeta: RouteMeta = {
  title: '网页分享卡片生成器',
  description: '填写标题/描述/图片等字段，生成 Open Graph 与 Twitter Card meta 标签并预览。',
  keywords: ['og', '分享卡片', 'meta', 'open graph', 'twitter card'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** OG 标签生成（W5），内核见 utils/formatTools.ts */
export default defineComponent({
  name: 'ToolsOgMetaGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：OG 元信息各字段（标题/描述/链接/图片/站点/类型/Twitter 卡片）----
    const title = ref('攒点工具箱')
    const description = ref('109 个在线小工具：转换、计算、加密、文本一站搞定')
    const url = ref('https://zandian.fight4beauty.com/tools')
    const image = ref('https://zandian.fight4beauty.com/og.png')
    const siteName = ref('攒点工具')
    const type = ref('website')
    const twitterCard = ref(true)

    // ---- 派生计算：按表单字段拼接 OG/Twitter meta 标签文本 ----
    const output = computed(() =>
      buildOgMeta({
        title: title.value,
        description: description.value,
        url: url.value,
        image: image.value,
        siteName: siteName.value,
        type: type.value,
        twitterCard: twitterCard.value
      })
    )

    return () => (
      <ToolPageShell title={t('tools.item.og-meta-generator.title')} description={t('tools.item.og-meta-generator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.ogTitle')}</span>
              <Input value={title.value} onChange={(e: { target: { value: string } }) => (title.value = e.target.value)} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.ogSiteName')}</span>
              <Input value={siteName.value} onChange={(e: { target: { value: string } }) => (siteName.value = e.target.value)} />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.ogDescription')}</span>
          <Input type="textarea"
            value={description.value}
            autoSize={{ minRows: 2, maxRows: 4 }}
            onChange={(e: { target: { value: string } }) => (description.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field og-pane__url">
              <span class="tool-plain__label">{t('tools.ui.ogPageUrl')}</span>
              <Input value={url.value} onChange={(e: { target: { value: string } }) => (url.value = e.target.value)} />
            </div>
            <div class="tool-plain__field og-pane__url">
              <span class="tool-plain__label">{t('tools.ui.ogImageUrl')}</span>
              <Input value={image.value} onChange={(e: { target: { value: string } }) => (image.value = e.target.value)} />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.ogType')}</span>
              <Input value={type.value} onChange={(e: { target: { value: string } }) => (type.value = e.target.value)} />
            </div>
            <Checkbox checked={twitterCard.value} onChange={(e: { target: { checked: boolean } }) => (twitterCard.value = e.target.checked)}>
              {t('tools.ui.ogTwitterCard')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.ogPreview')}</span>
          <div class="og-pane__preview">
            {image.value ? <img class="og-pane__image" src={image.value} alt={t('tools.ui.ogImageAlt')} /> : null}
            <div class="og-pane__text">
              <span class="og-pane__site">{siteName.value || url.value}</span>
              <strong class="og-pane__title">{title.value || t('tools.ui.ogNoTitle')}</strong>
              <span class="og-pane__desc">{description.value || t('tools.ui.ogNoDescription')}</span>
              <span class="og-pane__url">{url.value}</span>
            </div>
          </div>
          <div class="tool-plain__divider" />
          <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 6, maxRows: 14 }} />
          <div class="transform-pane__actions">
            <Button type="primary" onClick={() => copyText(output.value, t('tools.ui.copiedMeta'))}>{t('tools.ui.copyShort')}</Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
