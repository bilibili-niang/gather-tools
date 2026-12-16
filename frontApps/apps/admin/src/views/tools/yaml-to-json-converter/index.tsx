import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { FORMAT_ADAPTERS } from '../utils/formatConvert'

export const routeMeta: RouteMeta = {
  title: 'YAML 转 JSON',
  description: '把 YAML 粘贴转换为 JSON，解析错误内联提示。',
  keywords: ['yaml', 'yaml to json converter', '转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** YAML 转 JSON（W2）：TransformPane 薄壳，转换内核见 utils/formatConvert.ts */
export default defineComponent({
  name: 'ToolsYamlToJson',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.yaml-to-json-converter.title')} description={t('tools.item.yaml-to-json-converter.desc')}>
        <TransformPane
          placeholder={t('tools.ui.pasteFormatHint', { format: 'YAML' })}
          transform={FORMAT_ADAPTERS['yaml-to-json-converter']}
        />
      </ToolPageShell>
    )
  }
})
