import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { GIT_MEMO } from './data'

export const routeMeta: RouteMeta = {
  title: 'Git 备忘录',
  description: 'Git 常用命令速查：基础操作、分支、远程协作、撤销回退与技巧，点击复制。',
  keywords: ['git', '命令', '速查', '备忘录'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Git 备忘录（W3 E 类）：结构化数据见 ./data.ts */
export default defineComponent({
  name: 'ToolsGitMemo',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.git-memo.title')} description={t('tools.item.git-memo.desc')}>
        <ContentMemoShell sections={GIT_MEMO} note={t('tools.ui.memoGitNote')} />
      </ToolPageShell>
    )
  }
})
