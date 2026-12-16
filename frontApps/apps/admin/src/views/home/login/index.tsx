/**
 * 应用入口页（/home/login）：本页不承担登录职责——真实登录走全局登录弹窗
 * （composables/authFlow.tsx 的 openLoginModal 流程），这里只提供「选择要进入
 * 的应用」入口卡片。路由路径保持不变，避免已有深链断裂。
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Card } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

// 当前工作区内已存在的可选应用列表（静态）
// 可按需在后续增加其它应用及其 base 前缀
const APPS = [
  {
    key: 'admin',
    title: '后台管理（admin）',
    // 与 apps/admin 的 vite.config.ts 保持一致：base 由 package.json 的 name 决定
    baseName: 'admin'
  }
]

export default defineComponent({
  name: 'AppEntryPage',
  setup() {
    const { t } = useI18n();
    const goApp = (baseName: string) => {
      // 跳转到对应应用的根路径，应用自身会根据配置重定向到首页
      const origin = window.location.origin
      const url = `${origin}/${baseName}/`
      window.location.href = url
    }

    return () => (
      <div class="app-entry-page">
        <div class="app-entry-page__panel">
          <h2 class="app-entry-page__title">{t("sharePublic.card.entry.pickApp")}</h2>
          <div class="app-entry-page__list">
            {APPS.map(app => (
              <Card key={app.key} class="app-entry-page__card">
                <div class="app-entry-page__card-info">
                  <div class="app-entry-page__card-name">{app.title}</div>
                  <div class="app-entry-page__card-path">/{app.baseName}/</div>
                </div>
                <Button type="primary" onClick={() => goApp(app.baseName)}>{t("sharePublic.card.entry.enter")}</Button>
              </Card>
            ))}
          </div>
        </div>
      </div>
    )
  }
})

// 路由元信息：菜单隐藏；标题/描述对齐页面实际职责（应用入口选择，非登录）
export const routeMeta: RouteMeta = {
  title: '应用入口',
  description: '选择要进入的应用入口。',
  keywords: ['应用入口', '后台管理'],
  // 是否在菜单中隐藏
  hideInMenu: true,
  order: 1
}
