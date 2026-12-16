import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'JSON 转 YAML',
  description: '把 JSON 粘贴转换为 YAML。',
  keywords: ['json', 'json to yaml converter', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** JSON 转 YAML（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsJsonToYaml',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.json-to-yaml-converter.title')} description={t('tools.item.json-to-yaml-converter.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'JSON' })}
          transform={FORMAT_ADAPTERS['json-to-yaml-converter']}
        />
      </ToolPageShell>
    )
  }
})
