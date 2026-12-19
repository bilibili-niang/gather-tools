/**
 * 页面装修分组兜底页
 * 路由：/decoration
 * 职责：装修域父级路由容器，默认重定向到排序最靠前的子页面
 * 渲染：路由重定向提示文案
 */
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'

// 作为父级目录路由，默认重定向到该目录的首个子页面
export const routeMeta: RouteMeta = {
  title: '页面装修',
  description: '自定义页面布局、导航菜单、系统页面样式，打造个性化的用户界面。',
  keywords: ['页面装修', '自定义布局', '导航菜单', 'UI定制'],
  // 留空字符串表示自动跳转到本目录排序最靠前的子路由
  redirect: '',
  icon: 'platte',
  role: 'admin'
}

// 提供一个兜底组件，避免因为未导出默认组件导致路由初始化报错
export default defineComponent({
  name: 'DecorationRoot',
  setup() {
    const { t } = useI18n()
    return () => (
      <div class="decoration-redirect">
        {t('common.redirecting')}
      </div>
    )
  }
})
