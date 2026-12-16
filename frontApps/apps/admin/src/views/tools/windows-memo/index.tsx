import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { WINDOWS_MEMO } from './data'

export const routeMeta: RouteMeta = {
  title: 'Windows 备忘录',
  description: 'Windows 速查：Win+R 运行命令、终端命令与高频快捷键，点击复制。',
  keywords: ['windows', '快捷键', '命令', 'win+r'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Windows 备忘录（W3 E 类）：结构化数据见 ./data.ts */
export default defineComponent({
  name: 'ToolsWindowsMemo',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.windows-memo.title')} description={t('tools.item.windows-memo.desc')}>
        <ContentMemoShell sections={WINDOWS_MEMO} note={t('tools.ui.memoWindowsNote')} />
      </ToolPageShell>
    )
  }
})
