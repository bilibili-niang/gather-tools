import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'TOML 转 YAML',
  description: '把 TOML 粘贴转换为 YAML。',
  keywords: ['toml', 'toml to yaml', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** TOML 转 YAML（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsTomlToYaml',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.toml-to-yaml.title')} description={t('tools.item.toml-to-yaml.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'TOML' })}
          transform={FORMAT_ADAPTERS['toml-to-yaml']}
        />
      </ToolPageShell>
    )
  }
})
