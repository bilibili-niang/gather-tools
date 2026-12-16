import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import TransformPane from '../components/TransformPane/index'

export const routeMeta: RouteMeta = {
  title: 'JSON 压缩',
  description: '去掉 JSON 中所有多余空白，压缩为单行。',
  keywords: ['json', '压缩', 'minify'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** JSON 压缩：parse 后紧凑序列化 */
export default defineComponent({
  name: 'ToolsJsonMinify',
  setup() {
    const { t } = useI18n()
    const transform = (raw: string) => JSON.stringify(JSON.parse(raw))
    return () => (
      <ToolPageShell title={t('tools.item.json-minify.title')} description={t('tools.item.json-minify.desc')}>
        <TransformPane
          placeholder={t('tools.ui.jsonMinifyPlaceholder')}
          transform={transform}
          emptyHint={t('tools.ui.jsonMinifyEmpty')}
        />
      </ToolPageShell>
    )
  }
})
