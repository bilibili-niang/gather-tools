import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { PPT_MEMO } from './data'

export const routeMeta: RouteMeta = {
  title: 'PPT 备忘录',
  description: 'PPT 快捷键、设计速成与放映导出技巧，点击复制。',
  keywords: ['ppt', '幻灯片', '快捷键', '演示'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** PPT 备忘录（W3 E 类）：结构化数据见 ./data.ts */
export default defineComponent({
  name: 'ToolsPptMemo',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.ppt-memo.title')} description={t('tools.item.ppt-memo.desc')}>
        <ContentMemoShell sections={PPT_MEMO} note={t('tools.ui.memoPptNote')} />
      </ToolPageShell>
    )
  }
})
