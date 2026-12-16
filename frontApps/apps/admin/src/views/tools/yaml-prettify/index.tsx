import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'YAML 格式化',
  description: 'YAML 缩进美化与规范化，粘贴即格式化。',
  keywords: ['yaml', '格式化', '美化', '缩进'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** YAML 格式化（W2）：TransformPane 薄壳，内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsYamlPrettify',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.yaml-prettify.title')} description={t('tools.item.yaml-prettify.desc')}>
        <TransformPane
          placeholder={t('tools.ui.yamlPrettifyPlaceholder')}
          transform={FORMAT_ADAPTERS['yaml-prettify']}
          emptyHint={t('tools.ui.yamlPrettifyEmpty')}
        />
      </ToolPageShell>
    )
  }
})
