import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'XML 转 JSON',
  description: '把 XML 粘贴转换为 JSON。',
  keywords: ['xml', 'xml to json', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** XML 转 JSON（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsXmlToJson',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.xml-to-json.title')} description={t('tools.item.xml-to-json.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'XML' })}
          transform={FORMAT_ADAPTERS['xml-to-json']}
        />
      </ToolPageShell>
    )
  }
})
