// ============================================================
// C 端头部导航配置 — LandingHeader 的单一渲染源
// 桌面 nav / 移动菜单由本配置驱动;
// 「工具」入口已升级为注册表驱动的 hover 大卡片(ToolMegaMenu):
//   - tool 组仅保留「站内经典」存量(天气/节假日/资源榜单),渲染于卡片置顶区
//   - 工具箱 109+ 工具走 src/constants/tools.ts 注册表,新增工具 =
//     views/tools/<key>/ 目录 + tools.ts 加一行,Header/卡片/门户三处自动出现
// ============================================================

export type NavGroup = 'main' | 'tool'

export interface NavItem {
  /** 唯一标识 */
  key: string
  /** 显示文字 */
  label: string
  /** i18n 键（渲染优先，label 作兜底/数据值保留） */
  labelKey: string
  /** main: 主功能平铺; tool: 收进「工具」下拉 */
  group: NavGroup
  /** 目标路径 */
  path: string
  /** false 时不渲染(未上线工具先收录占位) */
  visible?: boolean
  /** 精确命中该路径时给 header 附加的主题皮肤类(前缀命中只做高亮,不换肤) */
  headerSkin?: 'share'
  /** 未登录时点击不直接跳转,先弹登录弹窗,登录成功后再跳目标路径 */
  requiresLogin?: boolean
}

/** 取路由首段作为高亮匹配前缀:/share/home → /share */
export const navRoutePrefix = (path: string) => `/${path.split('/').filter(Boolean)[0]}`

export const NAV_CONFIG: NavItem[] = [
  // —— 主功能平铺 ——
  {
    key: 'share',
    label: '网盘分享',
    labelKey: 'menu.nav.share',
    group: 'main',
    path: '/share/home',
    headerSkin: 'share',
  },
  { key: 'resume', label: '简历', labelKey: 'menu.nav.resume', group: 'main', path: '/resume/home', requiresLogin: true },
  { key: 'quiz', label: 'ai性格分析', labelKey: 'menu.nav.quiz', group: 'main', path: '/quiz' },
  {
    key: 'blog',
    label: '文章',
    labelKey: 'menu.nav.blog',
    group: 'main',
    path: '/blog',
    headerSkin: 'share',
  },
  // —— 工具下拉 ——
  { key: 'weather', label: '天气预报', labelKey: 'menu.nav.weather', group: 'tool', path: '/weather' },
  { key: 'holiday', label: '节假日计算', labelKey: 'menu.nav.holiday', group: 'tool', path: '/holiday' },
  { key: 'shareRank', label: '资源榜单', labelKey: 'menu.nav.shareRank', group: 'tool', path: '/share/rank' },
  // 未上线工具先收录,visible: false 不渲染
  { key: 'car3d', label: '3D汽车展示', labelKey: 'menu.nav.car3d', group: 'tool', path: '/car3d', visible: false },
]
