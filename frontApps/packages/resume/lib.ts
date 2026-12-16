import { RouterView } from 'vue-router'
import { ROUTE_META_PURE, type IRoute } from '@pkg/core'

export { default as ResumeHome } from './src/views/resume/home'

export const resumeRoutes: IRoute[] = [
  {
    path: '/resume',
    name: 'resume',
    component: RouterView,
    redirect: '/resume/home',
    meta: {
      title: '简历',
      icon: 'box',
      order: 2
    },
    children: [
      {
        path: '/resume/home',
        name: 'resume-home',
        meta: {
          title: '简历首页',
          hideInMenu: true,
          purePage: true,
          order: 2,
          keepAlive: true,
          // 个人数据页: 守卫登录态 + robots noindex (2026-11-12)
          requiresAuth: true
        },
        component: () => import('./src/views/resume/home')
      },
      {
        path: '/resume/list',
        name: 'resume-list',
        meta: {
          title: '简历列表',
          order: 1,
          requiresAuth: true
        },
        component: () => import('./src/views/resume/list')
      },
      {
        // 投递追踪 (2026-11-12 扩展⑧): 简单卡片列表 + 状态筛选
        path: '/resume/deliver',
        name: 'resume-deliver',
        meta: {
          title: '投递记录',
          order: 2,
          requiresAuth: true
        },
        component: () => import('./src/views/resume/deliver')
      },
      {
        path: '/resume/create',
        name: 'resume-create',
        meta: {
          title: '新建简历',
          hideInMenu: true,
          [ROUTE_META_PURE]: true,
          // 三栏编辑器各自内部滚动：外层卡片锁到内容区视口高
          fillHeight: true,
          order: 2,
          requiresAuth: true
        },
        component: () => import('./src/views/resume/create')
      },
      {
        // 公开分享页（2026-11-12 扩展①公开分享）：免登录可见性由后端 isPublic 控制，
        // 个人简历内容不进搜索引擎（noindex 由 router 守卫按 noindex 标记写入）。
        // purePage（2026-11-19 替代 pureInterface）：公开页不渲染带返回按钮的顶栏，
        // 且走 page-only 全屏链（无卡片 wrapper 背景拼接，修复下滚背景异常）
        path: '/resume/view/:id',
        name: 'resume-view',
        meta: {
          title: '在线简历',
          hideInMenu: true,
          purePage: true,
          requiresAuth: false,
          noindex: true,
          order: 3
        },
        component: () => import('./src/views/resume/view')
      }
    ]
  }
]

export { default as useResumeStore } from './src/stores/resume'
export type { MarkdownConfig } from './src/types/resume'
