import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { markdownToHtml } from '../utils/markdownRender'

export const routeMeta: RouteMeta = {
  title: 'Markdown 转 HTML',
  description: 'Markdown 渲染为 HTML（标题/列表/表格/代码块），支持预览与打印 PDF。',
  keywords: ['markdown', 'html', 'md', '渲染', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Markdown 转 HTML（W3）：左 MD 右 HTML 源码 + 渲染预览，内核见 utils/markdownRender.ts */
export default defineComponent({
  name: 'ToolsMarkdownToHtml',
  setup() {
    const { t } = useI18n()
    const input = ref('# 攒点工具\n\n支持 **粗体**、*斜体*、`行内码` 与表格：\n\n| 工具 | 波次 |\n| --- | --- |\n| 时间计算器 | 1 |\n\n- 列表一\n- 列表二\n')

    const html = computed(() => (input.value.trim() ? markdownToHtml(input.value) : ''))

    const printHtml = () => {
      const win = window.open('', '_blank')
      if (!win) return
      win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>打印</title></head><body>${html.value}</body></html>`)
      win.document.close()
      win.print()
    }

    return () => (
      <ToolPageShell title={t('tools.item.markdown-to-html.title')} description={t('tools.item.markdown-to-html.desc')}>
        <div class="tool-plain__panel">
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">Markdown</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 10, maxRows: 22 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.mdHtmlSource')}</span>
              <Input type="textarea" value={html.value} readonly autoSize={{ minRows: 10, maxRows: 22 }} />
            </div>
          </div>
          <div class="transform-pane__actions">
            <Button type="primary" disabled={!html.value} onClick={() => copyText(html.value, t('tools.ui.copiedHtml'))}>
              {t('tools.ui.mdCopyHtml')}
            </Button>
            <Button disabled={!html.value} onClick={printHtml}>
              {t('tools.ui.mdPrintPdf')}
            </Button>
          </div>
          {html.value ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.mdPreview')}</span>
              <div class="md-pane__preview" innerHTML={html.value} />
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
