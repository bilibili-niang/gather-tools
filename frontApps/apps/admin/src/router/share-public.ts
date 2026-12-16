/**
 * Share 公开路由（不需登录）
 *
 * Story: ENG-203
 * 来源：.docs/08-21/12-Resume-Share-P1交付包.md §3.7
 *
 * 设计：
 *   - 路径 /s/:urlHash；P5 SEO（D4）可选语言段同时支持 /en/s/:urlHash、/ja/s/:urlHash
 *   - requiresAuth: false 避开 router/index 的权限守卫
 *   - hideInMenu: true 不在侧边菜单显示
 *   - 不进入 MainLayout，使用独立 StandaloneLayout（全屏居中卡片）
 */

import type { RouteRecordRaw } from 'vue-router'

export const sharePublicRoutes: RouteRecordRaw[] = [
  {
    path: '/:localePrefix(en|ja)?/s/:urlHash',
    name: 'SharePublicDetail',
    component: () => import('@/views/share-public/index.vue'),
    meta: {
      title: '分享详情',
      requiresAuth: false,
      hideInMenu: true,
      public: true
    }
  }
]