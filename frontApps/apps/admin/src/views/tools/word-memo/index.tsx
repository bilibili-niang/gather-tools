import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { WORD_MEMO } from './data'

export const routeMeta: RouteMeta = {
  title: 'Word 备忘录',
  description: 'Word 快捷键、排版技巧与效率功能速查，点击复制。',
  keywords: ['word', '排版', '快捷键', '技巧'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Word 备忘录（W3 E 类）：结构化数据见 ./data.ts */
export default defineComponent({
  name: 'ToolsWordMemo',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.word-memo.title')} description={t('tools.item.word-memo.desc')}>
        <ContentMemoShell sections={WORD_MEMO} note={t('tools.ui.memoWordNote')} />
      </ToolPageShell>
    )
  }
})
