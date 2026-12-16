import type { RouteRecordRaw } from 'vue-router'
import type { RouteMeta } from '@/router/routeMeta'
import { resumeRoutes } from '@pkg/resume'

// 使用统一的 RouteMeta 类型定义

// 视图组件改为按需加载；仅 meta 采用 eager 导入，避免将所有视图打进一个包
// 排除任何位于 `components` 目录下的 index 文件，防止误注册子组件为路由
//
// ⚠️ 下面两个 glob 的 pattern 数组必须保持逐字一致（B14 复核）：
// 改任何一条排除规则必须同步两处，否则路由与菜单/SEO meta 静默错位。
// 不能抽成常量复用——Vite 的 import.meta.glob 强制字面量参数
// （实测 v5.4.21 报 "Invalid glob import syntax: Could only use literals"），
// viewModules（懒加载）与 metaModules（eager 取 routeMeta）也无法合并。
const viewModules = import.meta.glob([
  '../views/**/index.{tsx,vue}',
  '!../views/**/components/**/index.{tsx,vue}',
  '!../views/resume/**',
  '!../views/share-public/**',
  '!../views/test/**',
  '!../views/demo/**'
]) as Record<string, () => Promise<any>>
const metaModules = import.meta.glob([
  '../views/**/index.{tsx,vue}',
  '!../views/**/components/**/index.{tsx,vue}',
  '!../views/resume/**',
  '!../views/share-public/**',
  '!../views/test/**',
  '!../views/demo/**'
], {
  eager: true,
  import: 'routeMeta'
}) as Record<string, RouteMeta>

// 将路径 ../views/foo/bar/index.tsx => /foo/bar
const pathFromKey = (key: string) => {
  const clean = key
    .replace(/^\.\.\/views\//, '')
    .replace(/\/index\.(tsx|vue)$/i, '')
  return `/${clean}`
}

const pascal = (s: string) => s
  .split(/[-_\s]/)
  .filter(Boolean)
  .map(w => w.charAt(0).toUpperCase() + w.slice(1))
  .join('')

const toDefaultTitle = (routePath: string) => {
  const seg = routePath.split('/').filter(Boolean).pop() || 'Page'
  return pascal(seg)
}

// 生成 children 路由列表，同时记录原始 meta 以便后续处理 redirect
const rawMetaMap = new Map<string, RouteMeta>()

// 装修域路由改走 vue-router 原生懒加载（2026-10-28 实测）：
// 本 dev 环境（vite + Windows 映射盘）defineAsyncComponent 解析后不触发重渲染——
// loader 被调用且 Promise resolve（含即时 resolve 的平凡组件也复现），组件永远停在占位锚点，
// 隔离挂载同组件却正常；生产构建是否受影响未验证，但 vue-router 层 lazy import 双端均正常。
// 视图薄壳文件仅保留 routeMeta 供 eager 收集（菜单/守卫语义不变），其 default 不再被渲染。
const nativeLazyComponents: Record<string, RouteRecordRaw['component']> = {
  // 导航管理页本体是 navigationList（原视图文件渲染 <NavigationList/>）
  '/decoration/list': () => import('@pkg/decoration/navigation-list').then(m => ({ default: m.default })),
  '/decoration/navigation': () => import('@pkg/decoration/page-list').then(m => ({ default: m.default })),
  '/decoration/new': () => import('@pkg/decoration/page-new').then(m => ({ default: m.default })),
  '/decoration/systempage/list': () => import('@pkg/decoration/system-list').then(m => ({ default: m.default })),
  '/decoration/systempage/decorate': () => import('@pkg/decoration/system-page-decorate').then(m => ({ default: m.default }))
}

// 首先构建原始 children，同时记录 meta
const childrenRaw: RouteRecordRaw[] = Object.keys(viewModules).map((key) => {
  const path = pathFromKey(key)
  const name = path.slice(1).replace(/\//g, '-')
  const meta: RouteMeta = (metaModules[key] || {})
  rawMetaMap.set(path, meta)
  const title = meta.title || toDefaultTitle(path)

  return {
    path,
    name,
    icon: meta?.icon,
    component: nativeLazyComponents[path] ?? viewModules[key],
    meta: {
      title,
      requiresAuth: !!meta.requiresAuth,
      hideInMenu: !!meta.hideInMenu,
      hiddenInMenu: !!meta.hideInMenu,
      order: meta.order,
      icon: meta.icon,
      keepAlive: !!meta.keepAlive,
      // 透传 pureInterface 以便页面实时控制布局元素显示/隐藏
      pureInterface: !!meta.pureInterface,
      // 页面独占模式：仅渲染 RouterView，不显示侧边栏与顶部栏
      purePage: !!meta.purePage,
      // query 稳定页：同一 pathname 下 query 变化不重建页面组件
      queryStable: !!meta.queryStable,
      // 页面填满内容区高度：外层卡片锁到视口高，页面自行管理内部滚动
      fillHeight: !!meta.fillHeight,
      // 仅用于运行时判断（不参与菜单显示），保留 hideInProd 信息
      hideInProd: !!meta.hideInProd,
      // 路由所需角色：缺省视为登录即可访问，路由守卫按需拦截
      role: (meta as any).role,
      // 页面权限码：声明后守卫与菜单按码校验（权限体系重建 P1）
      permission: meta.permission
    } as any
  }
})

// Flatten resumeRoutes and merge into childrenRaw
const flattenRoutes = (routes: any[]) => {
  const res: any[] = []
  routes.forEach((r) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { children, ...rest } = r
    res.push(rest)
    if (children) {
      res.push(...flattenRoutes(children))
    }
  })
  return res
}
const resumeChildren = flattenRoutes(resumeRoutes)
// 简历首页要展示站点固定 header（LandingHeader）：页面组件在 @pkg/resume 包内（包不能反向引 app 侧组件），
// 装配层把该路由替换为宿主壳组件；仍走异步 chunk，不打进入口包
const resumeHomeRoute = resumeChildren.find((r: any) => r.path === '/resume/home')
if (resumeHomeRoute) {
  resumeHomeRoute.component = (() => import('@/components/resumeHomeShell')) as any
}
resumeChildren.forEach((r: any) => {
  if (r.path && r.meta) {
    rawMetaMap.set(r.path, r.meta as any)
  }
})
childrenRaw.push(...resumeChildren)

// 生产环境：过滤标记为 hideInProd 的路由，以及其子路由（同一级目录）
const prodHiddenParents = new Set<string>()
if (import.meta.env.PROD) {
  for (const [path, meta] of rawMetaMap.entries()) {
    const segs = (path || '').split('/').filter(Boolean)
    if (segs.length === 1 && meta?.hideInProd) {
      prodHiddenParents.add(segs[0])
    }
  }
}

const children: RouteRecordRaw[] = childrenRaw
  .filter((r) => {
    if (!import.meta.env.PROD) return true
    const meta: any = r.meta || {}
    if (meta.hideInProd) return false
    const segs = (r.path || '').split('/').filter(Boolean)
    const first = segs[0]
    return !prodHiddenParents.has(first)
  })
  .sort((a, b) => {
    const ao = (a.meta as any)?.order ?? 1000
    const bo = (b.meta as any)?.order ?? 1000
    return ao - bo
  })

// 计算每个父级目录的“首个子路由”（按 order 排序后的第一个）
const firstChildPathMap: Record<string, string | undefined> = {}
for (const r of children) {
  const segs = (r.path || '').split('/').filter(Boolean)
  if (segs.length >= 2) {
    const parent = segs[0]
    if (!firstChildPathMap[parent]) {
      firstChildPathMap[parent] = r.path
    }
  }
}

// 增强路由：父级页面若声明 redirect 且为空字符串，则跳转至该目录首个子路由
const enhancedChildren: RouteRecordRaw[] = children.map((r) => {
  const segs = (r.path || '').split('/').filter(Boolean)
  const meta = rawMetaMap.get(r.path || '')
  const rawRedirect = meta?.redirect
  let redirect: string | undefined
  if (typeof rawRedirect === 'string') {
    if (rawRedirect.trim() === '') {
      if (segs.length === 1) {
        const firstChild = firstChildPathMap[segs[0]]
        if (firstChild) redirect = firstChild
      }
    } else {
      redirect = rawRedirect
    }
  }
  // vue-router 类型禁止视图路由携带 redirect（RouteRecordSingleView.redirect?: never），
  // 但运行时 redirect 优先级高于 component，混合形态合法；类型边界真实存在，一次性断言收窄
  return redirect ? ({ ...r, redirect } as RouteRecordRaw) : r
})

export const generatedChildrenRoutes: RouteRecordRaw[] = enhancedChildren

/**
 * 路由路径 → i18n 菜单/标题 key（约定式,免改各页 routeMeta;需求 .docs/11-25）:
 * /admin/share/list → menu.admin.share.list;'/' → menu.home
 * 消息缺失时消费方回退 meta.title(中文),随翻译推进逐步生效
 */
export const menuKeyOfPath = (path: string): string => {
  const segs = (path || '').split('/').filter(Boolean)
  return segs.length === 0 ? 'menu.home' : `menu.${segs.join('.')}`
}

/**
 * 解析菜单/页面标题文案，兼容历史语言包结构：
 * - 叶子项（welcome / decoration.systempage.list 等）直接命中 menu.X 直串 → 用之
 * - 一级分组名历史上放在 menu.X.title（menu.X 是对象节点，t() 原样返回 key）→ 退回 .title 子键
 * - 两者皆缺失 → 回退 routeMeta 中文 title，保证新增页面在未补翻译前仍可读
 *
 * 两处消费方（SidebarMenu / applyDocumentTitle）共用，避免口径漂移。
 */
export const resolveMenuText = (
  t: (key: string) => string,
  key: string,
  fallback: string
): string => {
  const direct = t(key)
  if (direct && direct !== key) return direct
  const groupedKey = `${key}.title`
  const grouped = t(groupedKey)
  return grouped && grouped !== groupedKey ? grouped : fallback
}

// 菜单项结构：支持父子级关系（一级目录与二级目录）
export type MenuItem = {
  title: string
  /** i18n key(约定式派生,menuKeyOfPath);渲染时 t() 解析,缺失回退 title */
  titleKey?: string
  path?: string
  icon?: string
  order: number
  /** 访问所需角色（来自 routeMeta.role）；缺省表示登录即可见 */
  role?: string | string[]
  /** 页面权限码（来自 routeMeta.permission）；声明后菜单显隐走 hasPermission 口径 */
  permission?: string
  children: MenuItem[]
}

// 构建父子级菜单树
const buildMenuTree = (): MenuItem[] => {
  const visible = enhancedChildren.filter(r => !(r.meta as any)?.hideInMenu)
  const parents = new Map<string, MenuItem>()

  const ensureParent = (seg: string): MenuItem => {
    let parent = parents.get(seg)
    if (!parent) {
      // 如果存在同名的一级路由，则使用其 meta 作为父级信息
      const parentRoute = enhancedChildren.find(rr => rr.path === `/${seg}`)
      const pm = (parentRoute?.meta || {}) as any
      parent = {
        title: pm.title || pascal(seg),
        titleKey: menuKeyOfPath(parentRoute?.path ?? `/${seg}`),
        path: pm.hideInMenu ? undefined : parentRoute?.path,
        icon: pm.icon,
        order: pm.order ?? 1000,
        role: pm.role,
        permission: pm.permission,
        children: []
      }
      parents.set(seg, parent)
    }
    return parent
  }

  for (const r of visible) {
    const segs = (r.path || '').split('/').filter(Boolean)
    if (segs.length === 0) continue
    const meta: any = r.meta || {}
    const first = segs[0]
    const parent = ensureParent(first)

    if (segs.length === 1) {
      // 自身就是一级页面：补全父级信息（可点击）
      parent.title = meta.title || parent.title
      parent.titleKey = menuKeyOfPath(r.path)
      parent.path = r.path
      parent.icon = meta.icon || parent.icon
      parent.order = meta.order ?? parent.order
      parent.role = meta.role
      parent.permission = meta.permission
    } else {
      // 二级页面：挂到父级 children
      parent.children.push({
        title: meta.title || pascal(segs[1]),
        titleKey: menuKeyOfPath(r.path),
        path: r.path,
        icon: meta.icon,
        order: meta.order ?? 1000,
        role: meta.role,
        permission: meta.permission,
        children: []
      })
    }
  }

  const tree = Array.from(parents.values())
  tree.sort((a, b) => a.order - b.order)
  tree.forEach(p => p.children.sort((a, b) => a.order - b.order))
  return tree
}

export const menuTree: MenuItem[] = buildMenuTree()

/** 供路由守卫读取原始 routeMeta（含 description/keywords/noindex 等 SEO 字段，meta 透传链未包含它们） */
export const getRawRouteMeta = (path: string): RouteMeta | undefined => rawMetaMap.get(path)
