import { watch } from 'vue'
import type { RouteRecordRaw } from 'vue-router'
import MainLayout from '@/layouts/MainLayout'
import { i18n, type AppLocale } from '@/locales'
import { OG_LOCALE, localeAlternates, localeFromPath, stripLocalePrefix, withLocalePrefix } from '@/locales/localeUrl'
import {generatedChildrenRoutes, getRawRouteMeta, menuKeyOfPath, resolveMenuText} from './auto'
import {sharePublicRoutes} from './share-public'
import {registerRoutes, router, usePermissionStore, setLoginRequiredHandler} from '@pkg/core'
import { useAuthStore } from '@/store/auth'
import { openLoginModal } from '@/composables/authFlow'
import { startRouteLoading, finishRouteLoading, needRouteSkeleton } from '@/composables/useRouteLoading'

const defaultRoutePath = '/landing'

// 所有登录统一走登录弹窗（独立登录页已删除）：core 路由守卫未登录、core 请求层 401、登出流程
// 都通过这个注册点弹出登录框
setLoginRequiredHandler(() => openLoginModal())

// 测试路由已下线（2026-10-13 性能优化需求②）：auto.ts glob 排除 views/test/**，
// 原显式 /test 嵌套路由整块移除——测试页不再进生产路由与产物

// 将 admin 的根路由注册到 @pkg/core 的 router 实例上
// P5 SEO（D4）：可选语言段让 /、/en/、/ja/ 命中同一棵路由树，
// 避免复制 109 个工具页 + 后台页；redirect 必须回写前缀，否则 /en/ 会跳回 /landing
//
// children 必须转成相对路径（去前导 /）：auto.ts 为菜单/meta 映射生成的是绝对路径
// （如 /landing），而 vue-router 规定绝对路径 child 必须原样携带父级 :localePrefix
// 参数，否则 /ja/landing、/en/landing 一律落到 404（实测 vue-router warn：
// "Absolute path /landing must have the exact same param named localePrefix as its parent"）。
// 相对化后 /:localePrefix(en|ja)?/landing 同时命中无前缀与 en/ja 前缀。
const localeChildren: RouteRecordRaw[] = generatedChildrenRoutes.map((child) => {
  const relative = {
    ...child,
    path: child.path.startsWith('/') ? child.path.slice(1) : child.path
  }
  // 父级目录路由的字符串 redirect（如 /setting/profile、首个子路由）同样是绝对路径，
  // 多语前缀下会跳掉语言段（/ja/setting → /setting/profile）。转成函数式回写前缀。
  if (typeof child.redirect === 'string') {
    const raw = child.redirect.startsWith('/') ? child.redirect : `/${child.redirect}`
    relative.redirect = (to) => {
      const prefix = to.params.localePrefix
      const locale = (prefix === 'en' ? 'en-US' : prefix === 'ja' ? 'ja-JP' : 'zh-CN') as AppLocale
      return withLocalePrefix(raw, locale)
    }
  }
  return relative
})
router.addRoute({
  path: '/:localePrefix(en|ja)?',
  name: 'root',
  component: MainLayout,
  redirect: (to) => withLocalePrefix(defaultRoutePath, (to.params.localePrefix === 'en' ? 'en-US' : to.params.localePrefix === 'ja' ? 'ja-JP' : 'zh-CN') as AppLocale),
  children: localeChildren
})

// 注册 403 错误页面（不通过 auto.ts 自动生成，避免被权限守卫拦截）
router.addRoute({
  path: '/403',
  name: 'Error403',
  component: () => import('@/views/error/403/index.tsx'),
  meta: {
    title: '403 无权访问',
    requiresAuth: false,
    hideInMenu: true,
    order: 0
  }
})

// 兜底:未匹配路由直接渲染 404 组件。core 自带的同名匿名兜底会先注册并
// 抢占同分值路由,这里先移除它再挂独立实现的兜底页(redirect 到 /404 会
// 重挂载组件,其 showLoading 永不翻转,卡在「页面正在加载中」)
router.removeRoute('CoreNotFound')
router.addRoute({
  path: '/:pathMatch(.*)*',
  name: 'NotFound',
  component: () => import('@/views/error/404')
})

// 播放历史（登录即可访问；未登录由守卫弹登录框）
router.addRoute('root', {
  path: 'history',
  name: 'PlayHistory',
  component: () => import('@/views/history/index.tsx'),
  meta: {
    title: '播放历史',
    hideInMenu: true
  }
})

// 注册 Share 详情路由（需要 :id 动态参数，添加到 root 路由下）
router.addRoute('root', {
  path: 'share/detail/:id',
  name: 'ShareDetail',
  component: () => import('@/views/share/detail/index.tsx'),
  meta: {
    title: '分享详情',
    requiresAuth: false,
    hideInMenu: true,
    purePage: true
  }
})

// 注册 Share 作品聚合路由（需要 :tmdbId 动态参数；auto.ts 仅按目录生成静态路径，动态段必须在此手动注册）
router.addRoute('root', {
  path: 'share/work/:key',
  name: 'ShareWork',
  component: () => import('@/views/share/work/index.tsx'),
  meta: {
    title: '作品详情',
    requiresAuth: false,
    hideInMenu: true,
    purePage: true
  }
})

// 注册博客详情路由（需要 :id 动态参数，2026-10-13 博客功能）
router.addRoute('root', {
  path: 'blog/detail/:id',
  name: 'BlogDetail',
  component: () => import('@/views/blog/detail/index.tsx'),
  meta: {
    title: '文章详情',
    requiresAuth: false,
    hideInMenu: true,
    purePage: true
  }
})

// 注册 Share 公开路由（不鉴权；ENG-203）
sharePublicRoutes.forEach((route) => {
  router.addRoute(route as any)
})

// 旧版线上部署的 C 端路由为 /shares/*（书签与搜索引擎收录的是该形态），
// 现行路由为 /share/*，这里做兼容重定向，避免旧链接落到登录页/404
router.addRoute({
  path: '/:localePrefix(en|ja)?/shares/:pathMatch(.*)*',
  name: 'SharesLegacyRedirect',
  redirect: (to) => {
    const match = to.params.pathMatch
    const rest = (Array.isArray(match) ? match.join('/') : String(match ?? '')).replace(/\/+$/, '')
    const locale = to.params.localePrefix === 'en' ? 'en-US' : to.params.localePrefix === 'ja' ? 'ja-JP' : 'zh-CN'
    return { path: withLocalePrefix(`/share/${rest}`, locale as AppLocale), query: to.query, replace: true }
  }
})

// 生产部署切换后，旧会话引用的 chunk hash 已被新部署删除，动态 import 会 404
// （控制台表现为 Failed to fetch dynamically imported module + 页面白屏）。
// 捕获此类错误整页重载一次，用新 index.html 引用的新 chunk；5 秒内只重载一次防循环
// 导航完成（组件 chunk 已加载、组件即将挂载）→ 收起路由骨架，交给页面自带骨架
router.afterEach(() => {
  finishRouteLoading()
})

router.onError((error) => {
  // 导航异常同样收骨架，防止 chunk 加载失败把骨架卡在屏上
  finishRouteLoading()
  const message = String((error as Error)?.message || '')
  if (!/Failed to fetch dynamically imported module|Importing a module script failed|Loading( CSS)? chunk .* failed/i.test(message)) {
    return
  }
  const storageKey = 'router-chunk-reload-at'
  const lastReloadAt = Number(sessionStorage.getItem(storageKey) || 0)
  if (Date.now() - lastReloadAt < 5000) return
  sessionStorage.setItem(storageKey, String(Date.now()))
  window.location.reload()
})

// 同步注册到核心路由存储（期望一个路由数组），供基础布局与侧边菜单解析
registerRoutes([
  {
    path: '/',
    name: 'index',
    component: MainLayout as any,
    children: generatedChildrenRoutes
  } as any
])

/**
 * 页面标题:menu.* i18n key 优先(约定式,auto.ts menuKeyOfPath),缺失回退 routeMeta.title(中文);
 * 兜底文案走 menu.siteFallbackTitle(随语言切换)。品牌前缀「攒点工具」不翻译
 */
const applyDocumentTitle = (to: { path: string; meta?: Record<string, any> }): void => {
  // 带语言前缀的 URL 必须先剥前缀再查 menu key / rawMeta，否则 /en/landing → menu.en.landing 缺失回退中文
  const canonicalPath = stripLocalePrefix(to.path)
  const key = menuKeyOfPath(canonicalPath)
  const pageTitle = resolveMenuText(i18n.global.t, key, '') || to.meta?.title || ''
  document.title = pageTitle ? `攒点工具-${pageTitle}` : i18n.global.t('menu.siteFallbackTitle')
}

/**
 * 全局 hreflang / og:locale（P5 SEO D4）。
 * 路由层统一注入三语 alternates，覆盖所有页面（含未接 useSeoMeta 的工具页 / 后台页）；
 * useSeoMeta 仍可覆盖 href，但不做卸载还原，避免守卫/组件两套逻辑互相踩踏。
 */
const applySeoHead = (to: { path: string }): void => {
  const head = document.head
  const alternates = localeAlternates(stripLocalePrefix(to.path))
  const existing = head.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]')
  const seen = new Set<string>()
  for (const alt of alternates) {
    let el = Array.from(existing).find((node) => node.getAttribute('hreflang') === alt.hreflang)
    if (!el) {
      el = document.createElement('link')
      el.setAttribute('rel', 'alternate')
      el.setAttribute('hreflang', alt.hreflang)
      head.appendChild(el)
    }
    el.setAttribute('href', alt.href)
    seen.add(alt.hreflang)
  }
  existing.forEach((el) => {
    if (!seen.has(el.getAttribute('hreflang') ?? '')) el.remove()
  })
  let ogLocale = head.querySelector<HTMLMetaElement>('meta[property="og:locale"]')
  if (!ogLocale) {
    ogLocale = document.createElement('meta')
    ogLocale.setAttribute('property', 'og:locale')
    head.appendChild(ogLocale)
  }
  ogLocale.setAttribute('content', OG_LOCALE[i18n.global.locale.value as AppLocale] ?? 'zh_CN')
}

// 语言切回中文时会主动跳到无前缀 URL，下面守卫的「前缀保持」逻辑必须跳过这一次，
// 否则会被立刻改回 /en/... 形成循环
let suppressPrefixRestore = false

// 语言切换时重算标题/SEO head，并把 URL 前缀同步到目标语言
// （守卫只在导航时执行；侧边菜单经 SidebarMenu computed 响应）
watch(() => i18n.global.locale.value, (locale) => {
  const current = router.currentRoute.value
  if (!current.name) return // 初始化阶段 router 尚未就绪，避免空导航
  applyDocumentTitle(current)
  applySeoHead(current)
  const nextPath = withLocalePrefix(stripLocalePrefix(current.path), locale as AppLocale)
  if (nextPath !== current.path) {
    suppressPrefixRestore = true
    void router
      .replace({ path: nextPath, query: current.query, hash: current.hash })
      .catch(() => {})
      .finally(() => {
        suppressPrefixRestore = false
      })
  }
})

// 路由守卫：生产环境下拦截 test 路由，重定向至首页；区分登录态与权限不足
router.beforeEach(async (to, from, next) => {
  // -1. 前缀保持：从 /en|/ja 页面点站内链接时补回前缀，避免多语收录链掉回中文 URL；
  //     语言切回中文的那次 replace 由 suppressPrefixRestore 显式放行
  const fromLocale = localeFromPath(from.path)
  if (!suppressPrefixRestore && fromLocale && !localeFromPath(to.path)) {
    const prefixed = withLocalePrefix(to.path, fromLocale)
    if (prefixed !== to.path) {
      next({ path: prefixed, query: to.query, hash: to.hash, replace: true })
      return
    }
  }

  // 0. 全局设置页面标题与 SEO 兜底 meta（routeMeta 声明了 description/keywords/noindex 才写；
  //    页面组件仍可用 useSeoMeta 覆盖更具体的值，卸载恢复由 useSeoMeta 自管）
  applyDocumentTitle(to)
  applySeoHead(to)
  // 路由 chunk 加载期骨架（2026-11-25 详情页「无骨架」修复 A 方案）：
  // C 端详情页组件懒加载，chunk 加载段整页白屏——导航起点即开骨架（120ms 延迟防快导航闪帧），
  // 由 afterEach 在导航完成（含 chunk 加载）后收起，交给页面自带骨架无缝接管
  const canonicalPath = stripLocalePrefix(to.path)
  if (needRouteSkeleton(canonicalPath)) startRouteLoading()
  const seoMeta = getRawRouteMeta(canonicalPath)
  const head = document.head
  const ensureMeta = (name: string, content: string) => {
    let el = head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
    if (!el) {
      el = document.createElement('meta')
      el.setAttribute('name', name)
      head.appendChild(el)
    }
    el.setAttribute('content', content)
  }
  // robots 每次导航统一写（2026-10-09 SEO 深化）：登录墙后台页 noindex 防收录，
  // 公开页显式 index,follow 重置，防上一页残留（与 useSeoMeta 的 robots 覆盖互斥时以本守卫兜底）
  ensureMeta('robots', to.meta?.requiresAuth === true ? 'noindex, follow' : 'index, follow')
  if (seoMeta?.description || seoMeta?.keywords?.length || seoMeta?.noindex) {
    if (seoMeta.description) ensureMeta('description', seoMeta.description)
    if (seoMeta.keywords?.length) ensureMeta('keywords', seoMeta.keywords.join(','))
    if (seoMeta.noindex) ensureMeta('robots', 'noindex, follow')
  }

  // 1. requiresAuth: false 的路由直接放行
  if ((to.meta as any)?.requiresAuth === false) {
    next()
    return
  }

  // 3. 权限码优先（需求 §6.4，与 core 守卫 checkRoutePermission 同口径）：
  //    声明了 meta.permission 的路由按码校验（permission:account 等页面
  //    同时带 role:'admin' 时以码为准，否则非 admin 拿到码也会被 role 拦到 /403）
  const requiredPermission = (to.meta as any)?.permission as string | undefined
  const requiredRole = (to.meta as any)?.role as string | string[] | undefined
  if (!requiredPermission && !requiredRole) {
    next()
    return
  }

  // 4. 先判断登录态：未登录 → 打开登录弹窗（区分 401/403 的关键）
  const auth = useAuthStore()
  // 从 localStorage 恢复登录态（上个会话遗留 token），防止 token 有效但 authStore 为空时
  // 把已登录用户误判回登录弹窗
  auth.initFromLocal()
  if (!auth.isLogin) {
    openLoginModal()
    next({ path: withLocalePrefix(defaultRoutePath, i18n.global.locale.value as AppLocale), replace: true })
    return
  }

  // 5. 角色 store 还没初始化完成（刚登录完 / 刷新页面），先拉取再校验，消除越权闪现窗口
  const permissionStore = usePermissionStore()
  if (!permissionStore.isLoaded) {
    await auth.initPermission()
  }

  // 6. 已登录 + 权限已加载 → 真正校验（声明码按码，否则按角色）
  const denied = requiredPermission
    ? !permissionStore.hasPermission(requiredPermission)
    : !permissionStore.hasRole(requiredRole!)
  if (denied) {
    next({ path: '/403', replace: true })
    return
  }

  next()
})
export default router

export * from './jump'
