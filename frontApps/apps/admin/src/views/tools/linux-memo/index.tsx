import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { LINUX_MEMO } from './data'

export const routeMeta: RouteMeta = {
  title: 'Linux 备忘录',
  description: 'Linux 常用命令速查：文件、文本处理、系统进程、网络与权限，点击复制。',
  keywords: ['linux', '命令', '速查', 'shell'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** Linux 备忘录（W3 E 类）：结构化数据见 ./data.ts */
export default defineComponent({
  name: 'ToolsLinuxMemo',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.linux-memo.title')} description={t('tools.item.linux-memo.desc')}>
        <ContentMemoShell sections={LINUX_MEMO} note={t('tools.ui.memoLinuxNote')} />
      </ToolPageShell>
    )
  }
})
