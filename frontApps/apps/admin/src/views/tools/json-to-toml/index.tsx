import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'JSON 转 TOML',
  description: '把 JSON 粘贴转换为 TOML。',
  keywords: ['json', 'json to toml', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** JSON 转 TOML（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsJsonToToml',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.json-to-toml.title')} description={t('tools.item.json-to-toml.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'JSON' })}
          transform={FORMAT_ADAPTERS['json-to-toml']}
        />
      </ToolPageShell>
    )
  }
})
