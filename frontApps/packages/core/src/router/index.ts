import { createRouter, createWebHistory, type RouteRecordRaw, type NavigationGuardNext } from 'vue-router'

import BasicLayout, { BasicLayoutException } from '../components/layouts/basic-layout'
import PageView from '../components/layouts/page-view'
import Exception404 from '../views/exception/404'
import useBasicLayoutStore from '../stores/basic-layout'
import useUserStore from '../stores/user'
import usePermissionStore from '../stores/permission'
import blank from '../views/exception/blank'
import { last } from 'lodash-es'
import { AppProgress } from '../components/baseApp'
import { setLoginRequiredHandler, triggerLoginRequired } from './loginRequired'

export { BasicLayout, PageView, Exception404 }
export { setLoginRequiredHandler }

export type IRoute = RouteRecordRaw & {
  meta?: {
    /** 标题 */
    title?: string
    /** 图标 */
    icon?: string
    /** 在菜单栏隐藏 */
    hiddenInMenu?: boolean
    /** 在标签页隐藏 */
    hiddenInTab?: boolean
    /** 开启状态缓存 */
    keepAlive?: boolean

    /** 页面填满内容区高度：外层卡片锁到视口高，页面根 height:100% 才有确定基准，长内容改为页面内部滚动 */
    fillHeight?: boolean

    /** 展示面包屑，仅 BasicLayout 有效 */
    showBreadcrumb?: boolean
    /** 展示标签页，仅 BasicLayout 有效 */
    showLabelTab?: boolean

    /** 所需角色（渐进口径：未声明 permission 的路由按角色校验） */
    role?: string | string[]

    /** 页面权限码（权限体系重建 P1）：声明后守卫按码校验 hasPermission */
    permission?: string
  }
}
const router = createRouter({
  // 2026-10-09 路由切 history 模式（SEO 根治，.docs/10-08 SEO 侦察）：hash 深链对爬虫是死链、
  // sitemap 产出的非 hash URL 无法直达。配套：vercel.json 加 SPA fallback rewrite（深链回 index.html）、
  // admin main.ts 做 /#/ 旧链接兼容转移。dev base=/admin/ 由 vite 自带 fallback；生产后端 /admin 回退已支持
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/404',
      name: '404',
      meta: { title: '404', hiddenInTab: true, hiddenInMenu: true },
      component: Exception404
    },
    {
      path: '/blank',
      name: 'blank',
      meta: {
        title: '',
        hiddenInTab: true,
        hiddenInMenu: true
      },
      component: blank
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'CoreNotFound',
      component: BasicLayoutException
    }
  ]
})

/**
 * 公开路径白名单（免登录）：精确匹配 + 前缀匹配（/test 匹配 /test 与 /test/xxx）。
 *
 * ⚠️ 此处是唯一数据源，守卫两处（checkRoutePermission / beforeEach）共用——
 *    此前两处各自内联同一份字面量，改一处漏一处。
 *
 * ⚠️ 为什么不改成读 meta.requiresAuth：auto.ts 对 glob 生成的路由做
 *    `requiresAuth: !!meta.requiresAuth` 归一化，未声明该字段的后台页会被
 *    归成 false，按 meta 放行等于把它们全部对匿名开放。
 *
 * /resume/view：简历公开分享页（2026-11-19 修复）。路由 meta 虽已声明
 *   requiresAuth:false，但 core 守卫先于 app 层执行且只认本白名单，
 *   漏加导致分享链接访客被弹登录框并跳走。前缀匹配只放行 view，
 *   /resume/list、/resume/create 等需登录页不受影响。
 * /quiz：落地页导航「ai性格分析」公开入口（navConfig 未标 requiresLogin，同批修复）。
 * /s：资源分享公开详情页（meta 声明 requiresAuth:false，兑现声明）。
 */
const PUBLIC_PATHS = [
  '/landing', '/404', '/blank', '/test', '/weather', '/car3d',
  '/share', '/blog', '/holiday', '/tools',
  '/resume/view', '/quiz', '/s'
]

/**
 * 校验路径是否匹配白名单
 * 支持精确匹配与前缀匹配(/test 匹配 /test 与 /test/xxx)
 * @param targetPath 当前跳转路径
 * @param publicPaths 白名单路径列表
 * @returns 是否放行
 */
function isPublicPath(targetPath: string, publicPaths: string[]): boolean {
  // P5 SEO（D4）：/en/ /ja/ 前缀页与无前缀页走同一套公开路径判定，
  // 否则语言前缀页会被 core 守卫弹登录框并跳走（页面本身 meta.requiresAuth:false 也救不了）
  const normalized = targetPath.replace(/^\/(en|ja)(?=\/|$)/, '') || '/'
  return publicPaths.some(p => p === normalized || normalized.startsWith(p + '/'))
}

/**
 * 检查路由权限
 * @param to 目标路由
 * @param permissionStore 权限 store
 * @returns 是否有权限
 */
function checkRoutePermission(to: any, permissionStore: ReturnType<typeof usePermissionStore>): boolean {
  // 不需要权限的路由。角色校验统一由各 app 层守卫处理（admin 层 403），此处只做公开路径放行
  if (isPublicPath(to.path, PUBLIC_PATHS)) {
    return true
  }

  // 权限码优先（权限体系重建 P1，需求 §6.4）：声明了 permission 的路由按码校验
  const permission = to.meta?.permission
  if (permission) {
    return permissionStore.hasPermission(permission)
  }

  // 未声明码的老路由：按角色校验（渐进口径，逐页迁移到 permission 后收敛）
  const role = to.meta?.role
  if (role) {
    return permissionStore.hasRole(role)
  }

  // 默认登录即可访问
  return true
}

router.beforeEach(async (to, from, next) => {
  AppProgress.start()

  const permissionStore = usePermissionStore()
  const userStore = useUserStore()

  // 0. 白名单路由直接放行（唯一数据源 PUBLIC_PATHS，勿在此内联字面量）
  if (isPublicPath(to.path, PUBLIC_PATHS)) {
    next()
    return
  }

  // 1. 检查是否已登录
  if (!userStore.isLogin) {
    // 尝试从本地存储判断是否有 Token
    const token = localStorage.getItem('Blade-Auth') || localStorage.getItem('Authorization')
    if (token) {
      // 有 Token 但未登录（可能是刷新页面），尝试获取用户信息
      try {
        await userStore.getUserInfo()
        if (userStore.isLogin) {
          // 获取成功，继续后续逻辑
          // 检查权限（仅在权限已加载后才校验）
          if (permissionStore.isLoaded && !checkRoutePermission(to, permissionStore)) {
             next('/404')
             return
          }
          next()
          return
        }
      } catch (e) {
        console.error('[Router] 自动登录失败', e)
      }
    }

    // 无 Token 或自动登录失败：打开应用注册的登录入口（admin 为登录弹窗），回落公开首页
    triggerLoginRequired()
    next({ path: '/', replace: true })
    return
  }

  // 2. 检查权限（仅在权限已加载后才校验，避免刷新页面时权限未加载导致误跳 404）
  if (userStore.isLogin && permissionStore.isLoaded && !checkRoutePermission(to, permissionStore)) {
    // 无权限，跳转到 403 或 404
    next('/404')
    return
  }

  next()
})

router.afterEach((to, from, failure) => {
  AppProgress.done()
  const basicLayoutStore = useBasicLayoutStore()
  if (to.meta?.hiddenInTab !== true && typeof basicLayoutStore.addPageTab === 'function') {
    basicLayoutStore.addPageTab({
      key: to.name as string,
      label: (to.meta?.title ?? to.name) as string,
      path: to.path
    })
  }
  if (typeof basicLayoutStore.toggleTab === 'function') {
    basicLayoutStore.toggleTab(to.name as string)
  }

  window.parent?.postMessage?.(
    {
      url: window.location.href,
      route: last(to.matched)?.path,
      path: to.path,
      ice: true
    },
    '*'
  )
})

export default router

/** 路由初始化完成 */
router.isReady().then(() => {
  useUserStore()
})

export const defineRoute = (route: IRoute) => route
;(window as any).__router__ = router

/** 注册路由 */
export const registerRoutes = (routes: IRoute[]) => {
  // 这里防止 pinia尚未挂载导致出错。
  setTimeout(() => {
    useBasicLayoutStore().registerRoutes(routes)
  })
}
