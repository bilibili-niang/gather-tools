import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'
import { markdownTableToCsv } from '../utils/jsonTools'

export const routeMeta: RouteMeta = {
  title: 'Markdown 表格转 CSV',
  description: 'Markdown 表格一键转换为 CSV，含引号转义。',
  keywords: ['markdown', 'csv', '表格转换', 'md 表格'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Markdown 表格转 CSV（W2）：TransformPane 薄壳，内核见 utils/jsonTools.ts */
export default defineComponent({
  name: 'ToolsMarkdownTableToCsv',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.markdown-table-to-csv.title')} description={t('tools.item.markdown-table-to-csv.desc')}>
        <TransformPane
          placeholder={t('tools.ui.mdTablePlaceholder')}
          transform={markdownTableToCsv}
          emptyHint={t('tools.ui.mdTableEmpty')}
        />
      </ToolPageShell>
    )
  }
})
