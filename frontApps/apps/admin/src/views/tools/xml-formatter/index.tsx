import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'XML 格式化',
  description: 'XML 缩进美化，保留属性，粘贴即格式化。',
  keywords: ['xml', '格式化', '美化', '缩进'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** XML 格式化（W2）：TransformPane 薄壳，内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsXmlFormatter',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.xml-formatter.title')} description={t('tools.item.xml-formatter.desc')}>
        <TransformPane
          placeholder={t('tools.ui.xmlPrettifyPlaceholder')}
          transform={FORMAT_ADAPTERS['xml-formatter']}
          emptyHint={t('tools.ui.xmlPrettifyEmpty')}
        />
      </ToolPageShell>
    )
  }
})
