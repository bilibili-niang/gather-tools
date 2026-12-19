/**
 * 系统设置分组兜底页
 * 路由：/setting
 * 职责：设置域父级兜底容器，默认重定向到个人账号设置
 * 渲染：设置域占位说明文案
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import type { RouteMeta } from '@/router/routeMeta'

// 提供一个兜底组件，避免因为未导出默认组件导致路由初始化报错
export default defineComponent({
  name: 'SettingRoot',
  setup() {
    const { t } = useI18n();
    return () => (
      <div class="setting-root">
        {t("setting.provider.root")}
      </div>
    )
  }
})

export const routeMeta: RouteMeta = {
  title: '系统设置',
  description: '管理你的账号信息、安全设置、偏好配置等，个性化你的使用体验。',
  keywords: ['系统设置', '账号设置', '偏好配置'],
  // 保留 icon 名 'seeting'：与 packages/ui icon 库 SVG symbol ID 保持一致（icon-seeting）
  // TODO: 重构 icon 库时统一改为 'setting'
  icon: 'seeting',
  order: 99,
  redirect: '/setting/profile'
}
