import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { jsonToCsv } from '../utils/jsonTools'

export const routeMeta: RouteMeta = {
  title: 'JSON 转 CSV',
  description: '对象数组 JSON 一键转换为 CSV 表格，自动合并全部字段。',
  keywords: ['json', 'csv', '转换', '表格'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** JSON 转 CSV（W2）：TransformPane 薄壳，内核见 utils/jsonTools.ts */
export default defineComponent({
  name: 'ToolsJsonToCsv',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.json-to-csv.title')} description={t('tools.item.json-to-csv.desc')}>
        <TransformPane
          placeholder={t('tools.ui.jsonToCsvPlaceholder')}
          transform={jsonToCsv}
          emptyHint={t('tools.ui.jsonToCsvEmpty')}
        />
      </ToolPageShell>
    )
  }
})
