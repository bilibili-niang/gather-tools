import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import ContentMemoShell from '../components/ContentMemoShell/index'
import { MAC_GUIDE } from './data'

export const routeMeta: RouteMeta = {
  title: '本地 MAC 地址',
  description: '浏览器无法读取 MAC 地址——这里是 Windows/macOS/Linux/手机查看 MAC 的方法指引。',
  keywords: ['mac', '物理地址', '网卡', '查看方法'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 本地 MAC 指引页（W3 E 类）：浏览器安全模型不允许读 MAC（C9 共识：不可行能力降级为内容指引页，
 * 参考站同款处理），本页给各系统自查命令，点击复制。
 */
export default defineComponent({
  name: 'ToolsLocalMacAddress',
  setup() {
    const { t } = useI18n()
    return () => (
      <ToolPageShell title={t('tools.item.local-mac-address.title')} description={t('tools.item.local-mac-address.desc')}>
        <ContentMemoShell sections={MAC_GUIDE} note={t('tools.ui.macGuideNote')} />
      </ToolPageShell>
    )
  }
})
