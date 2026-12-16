import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'TOML 转 JSON',
  description: '把 TOML 粘贴转换为 JSON。',
  keywords: ['toml', 'toml to json', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** TOML 转 JSON（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsTomlToJson',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.toml-to-json.title')} description={t('tools.item.toml-to-json.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'TOML' })}
          transform={FORMAT_ADAPTERS['toml-to-json']}
        />
      </ToolPageShell>
    )
  }
})
