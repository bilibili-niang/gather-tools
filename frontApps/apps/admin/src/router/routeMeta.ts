export interface RouteMeta {
  /** 页面标题，用于导航与标签显示 */
  title: string
  /** 是否需要登录权限 */
  requiresAuth?: boolean
  /** 是否在菜单中隐藏 */
  hideInMenu?: boolean
  /** 正式环境隐藏该路由（生产构建不展示），父级为 true 时其子路由也不展示 */
  hideInProd?: boolean
  /** 菜单或路由的排序权重（越小越靠前） */
  order?: number
  /** 图标名称或路径（按项目约定） */
  icon?: string
  /** 是否缓存页面组件（基于 KeepAlive） */
  keepAlive?: boolean
  /** 纯界面模式：用于控制布局元素的显示/隐藏 */
  pureInterface?: boolean
  /** 页面独占模式：仅渲染 RouterView，不显示侧边栏与顶部栏 */
  purePage?: boolean
  /**
   * 查询参数稳定页：同一 pathname 下 query 变化不重建页面组件。
   * 用于列表页自管 URL 同步（?page= / 筛选参数）场景；默认沿用 fullPath key，
   * 保持依赖 query 变化重新初始化 setup 的旧页面行为不变。
   */
  queryStable?: boolean
  /**
   * 页面填满内容区高度：外层卡片锁到视口高度（不再随内容长高），
   * 由页面自行管理内部滚动（如 SearchTable 表体限高内滚、筛选/分页常驻）。
   * 适用于数据列表页；纯展示长页不要开（会截断内容）
   */
  fillHeight?: boolean
  /** 可选的路由重定向，留空字符串时默认跳至该目录首个子路由 */
  redirect?: string
  /** 路由所需的角色（用于路由守卫鉴权，如 'admin'）；缺省则登录即可访问 */
  role?: string | string[]
  /**
   * 页面权限码（权限体系重建 P1，如 'user:list'）。
   * 声明后路由守卫与菜单按码校验（hasPermission），未声明的路由走 role/登录即可的渐进口径。
   * 码须与 Vite 权限收集插件产出的 permission-manifest.json 页面码一致
   * （声明值优先于路径派生值）。
   */
  permission?: string
  /** SEO：页面描述（用于 meta description） */
  description?: string
  /** SEO：关键词数组（用于 meta keywords） */
  keywords?: string[]
  /** SEO：是否禁止索引（noindex） */
  noindex?: boolean
}

// 可选的辅助函数，提供类型提示与常量导出
export const defineRouteMeta = (meta: RouteMeta) => meta