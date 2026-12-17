import './style.scss'
import { computed, defineComponent, KeepAlive, onBeforeUnmount, onMounted, ref, watch , defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterView, useRoute, useRouter } from 'vue-router'
import { menuTree } from '@/router/auto'
import { Button, Icon } from '@pkg/ui'
import { ROUTE_META_PURE_INTERFACE } from '@pkg/core'
import AppUserDropdown from '../../components/appUserDropdown'
import MessageBell from '../../components/MessageBell'
import LocaleToggle from '../../components/localeToggle'
import GithubLink from '../../components/githubLink'
import SidebarMenu from '../../components/sidebarMenu'
// 路由 chunk 加载期骨架（2026-11-25 详情页「无骨架」修复 A 方案）：
// C 端详情页组件懒加载，chunk 期整页白屏——导航期间用通用骨架顶上，与页面自带骨架无缝衔接
import RouteLoadingSkeleton from '../../components/RouteLoadingSkeleton'
import { routeLoading } from '@/composables/useRouteLoading'
// 装修头部异步化（2026-10-13 性能优化③）：装修库 222 文件+vant 全量移出首屏主链路，
// 仅 pureInterface 页面（原 test 页已下线）真正渲染时才按需加载
// ⚠️ loader 必须直接返回组件（.then(m => m.renderHeader)）——
// 返回 { default: comp } 普通对象时 defineAsyncComponent 不解包（vue-router 懒加载才解），
// 会渲染成空（发布按钮消失事故，2026-10-28）
const RenderHeader = defineAsyncComponent(() => import('@pkg/decoration').then(m => m.renderHeader))

export default defineComponent({
    name: 'MainLayout',
    setup() {
      const route = useRoute()
      const r = useRouter()
      const { t } = useI18n()
      const expanded = ref<Record<string, boolean>>({})
      // 路由身份 key：默认 fullPath（query 变化即重挂，兼容依赖 query 初始化的旧页面）；
      // 声明 queryStable 的列表页改用 path，翻页/筛选同步 URL 时保留组件内筛选状态
      const routeViewKey = computed(() =>
        (route.meta as any)?.['queryStable'] ? route.path : route.fullPath
      )
      const pureInterface = computed(() => {
        const val = (route.meta as any)?.[ROUTE_META_PURE_INTERFACE]
        return typeof val === 'boolean' ? val : false
      })
      // 页面独占：仅渲染 RouterView，不显示侧边栏与顶部栏
      const pageOnly = computed(() => {
        const metaVal = (route.meta as any)?.purePage
        const queryVal = route.query?.pageOnly === 'true'
        return Boolean(metaVal) || queryVal
      })

      // 移动端适配：≤768px 时侧边栏转为抽屉，顶栏出现汉堡开关
      const sidebarOpen = ref(false)
      const mobileQuery = window.matchMedia('(max-width: 768px)')
      const isMobile = ref(mobileQuery.matches)
      const onMobileQueryChange = (e: MediaQueryListEvent) => {
        isMobile.value = e.matches
        if (!e.matches) sidebarOpen.value = false
      }
      // resize 兜底：老 Safari/部分 webview 的 matchMedia change 事件不可靠
      const syncMobileState = () => {
        isMobile.value = mobileQuery.matches
        if (!mobileQuery.matches) sidebarOpen.value = false
      }
      // 侧栏收起模式（2026-11-19）：只收菜单、顶栏保留，hover 左缘浮出。
      // localStorage 持久化跨会话恢复；移动端不生效（走抽屉交互）。
      // revealSide 是「临时展开」位：热区 mouseenter 置位，面板 mouseleave 复位。
      const SIDEBAR_MODE_KEY = 'admin:sidebar-collapsed'
      const collapsedInit = (() => {
        try { return localStorage.getItem(SIDEBAR_MODE_KEY) === '1' } catch { return false }
      })()
      const sidebarCollapsed = ref(collapsedInit)
      const revealSide = ref(false)
      const toggleSidebarCollapsed = () => {
        sidebarCollapsed.value = !sidebarCollapsed.value
        revealSide.value = false
        try { localStorage.setItem(SIDEBAR_MODE_KEY, sidebarCollapsed.value ? '1' : '0') } catch { /* 隐私模式写入失败静默 */ }
      }

      onMounted(() => {
        mobileQuery.addEventListener('change', onMobileQueryChange)
        window.addEventListener('resize', syncMobileState)
      })
      onBeforeUnmount(() => {
        mobileQuery.removeEventListener('change', onMobileQueryChange)
        window.removeEventListener('resize', syncMobileState)
      })

      // 进入包含当前子路由的分组时，记录展开状态为 true，后续不随路由切换自动收起
      const ensureActiveGroupExpanded = () => {
        const activeGroup = menuTree.find(g => g.children?.some((c: any) => c.path === route.path))
        if (activeGroup) {
          const key = activeGroup.path || activeGroup.title
          if (expanded.value[key] === undefined) {
            expanded.value[key] = true
          }
        }
      }
      ensureActiveGroupExpanded()
      watch(() => route.path, () => {
        ensureActiveGroupExpanded()
        // 移动端抽屉：路由跳转后自动收起侧边栏
        sidebarOpen.value = false
      })

      // 路由 chunk 加载期骨架（A 方案）：导航 share/detail、share/work 期间为 true，
      // 覆盖组件懒加载的白屏段；导航完成即收，交给页面自带骨架（两段视觉连续）
      return () =>
        routeLoading.value ? (
          <RouteLoadingSkeleton />
        ) : (
        <>
          {pageOnly.value ? (
            <div class="main-layout__page-only">
              <RouterView
                v-slots={{
                  default: ({ Component, route }: any) => (
                    /**
                     * 包装 div 必须无 key 跨导航稳定：key=fullPath 会让子树（含 KeepAlive）
                     * 每次导航整体重挂、缓存恒空（keepAlive 曾全局失效的根因）。
                     * 路由身份改由内层组件的 key=fullPath 承载。
                     * 类名按实际样式链修正（B14）：view-transition-wrapper 系列样式只定义在
                     * `.main-layout .main-content .bottom-content` 链内，page-only 容器不命中
                     * （原嵌套两层逐字相同的 wrapper 属冗余+误导，已删一层）；purePage 整页
                     * 不挂卡片类，仅 query pageOnly 的非 purePage 页面保留全局原子类
                     * ice-surface-card；fillHeight 变体在此链无样式，不再挂。
                     */
                    <div class={route?.meta?.purePage ? undefined : 'ice-surface-card'}>
                      {/* keepAlive 分支暂时降级为直渲染（2026-10-28 实证：vue 3.5.39 + vue-router 4.6.4 下
                          KeepAlive 包 RouterView slot 的 vnode 渲染出注释锚点空白，全仓仅 decoration 三页用
                          keepAlive，缓存收益小于可用性；恢复前先在两分支下复测） */}
                      {route?.meta?.keepAlive ? (
                        <KeepAlive><Component key={routeViewKey.value} /></KeepAlive>
                      ) : (
                        <Component key={routeViewKey.value} />
                      )}
                    </div>
                  )
                }}
              />
            </div>
          ) : (
            <div class={{
              'main-layout': true,
              'no-sidebar': pureInterface.value,
              'mobile-sidebar-open': sidebarOpen.value,
              'sidebar-collapsed': sidebarCollapsed.value && !isMobile.value,
              'sidebar-reveal': sidebarCollapsed.value && revealSide.value && !isMobile.value
            }}>
              {!pureInterface.value && (
                <div
                  class={{
                    'main-sidebar-mask': true,
                    'main-sidebar-mask-visible': sidebarOpen.value
                  }}
                  onClick={() => {
                    sidebarOpen.value = false
                  }}
                />
              )}
              {/* 侧栏收起热区：收起后鼠标靠近屏幕左缘临时唤出菜单浮层 */}
              {!isMobile.value && !pureInterface.value && sidebarCollapsed.value && (
                <div
                  class="sidebar-hotzone sidebar-hotzone-side"
                  onMouseenter={() => { revealSide.value = true }}
                />
              )}
              {!pureInterface.value ? <SidebarMenu onMouseleave={() => { revealSide.value = false }}/> : null}
              <section class={{
                'main-content': true,
                'main-content-full-width': pureInterface.value,
              }}>
                {/* 顶部工具栏 */}
                <div class={{
                  'main-topbar': true,
                  'ice-surface-card': true,
                  'main-topbar-pure-background': pureInterface.value
                }}
                >
                  <div class="main-topbar__inner">
                    {!pureInterface.value && isMobile.value && (
                      <Button
                        type="text"
                        class="topbar-menu-toggle"
                        aria-label={t('common.openNavMenu')}
                        icon={<Icon name="menu"/>}
                        onClick={() => {
                          sidebarOpen.value = !sidebarOpen.value
                        }}
                      />
                    )}
                    {/* 侧栏折叠按钮（桌面端）二态：展开 ↔ 收起，点击结果完全可预测。
                        图标用 sprite 实有图标；提示用外层原生 span 的 title（antd Tooltip 经 UiButton
                        封装链注入事件后不触发、AntButton 又会吞 title props，2026-11-10 双实测）。 */}
                    {!pureInterface.value && !isMobile.value && (
                      <span
                        class="topbar-sidebar-toggle-wrap"
                        title={t(sidebarCollapsed.value ? 'common.expandSidebar' : 'common.collapseSidebar')}
                      >
                        <Button
                          type="text"
                          class="topbar-sidebar-toggle"
                          aria-label={t(sidebarCollapsed.value ? 'common.expandSidebar' : 'common.collapseSidebar')}
                          aria-expanded={!sidebarCollapsed.value}
                          aria-controls="main-sidebar"
                          icon={<Icon name={sidebarCollapsed.value ? 'right' : 'left'}/>}
                          onClick={toggleSidebarCollapsed}
                        />
                      </span>
                    )}
                    {pureInterface.value && (
                      <Button
                        type="primary"
                        class="header-back-btn"
                        onClick={() => {
                          r.back()
                        }}
                        icon={<Icon name="back-one"/>}
                      >
                        {t('common.back')}
                      </Button>
                    )}

                    <div class={{
                      'topbar-spacer': true
                    }}/>
                    {pureInterface.value ? <RenderHeader/>
                      :
                      <div class="topbar-user-actions">
                        {/* 消息盒子铃铛（0925）：后台异步任务回执，WS 实时未读角标 */}
                        {/* 项目 GitHub 仓库入口（12-17 需求）：语言切换左侧 */}
<GithubLink/>
                        {/* 语言切换（.docs/11-25 多语言需求）：三语原生名不随界面翻译 */}
<LocaleToggle/>
<MessageBell/>
                        <AppUserDropdown/>
                      </div>
                    }
                  </div>
                </div>

                <div class="bottom-content">
                  <RouterView
                    v-slots={{
                      default: ({ Component, route }: any) => {
                        if (!Component) return null
                        const isRouterView = Component.type.name === 'RouterView' || Component.type === RouterView
                        if (isRouterView) {
                          return <Component />
                        }
                        // 同桌面分支：包装 div 无 key 保持稳定，路由身份由内层组件 key 承载
                        return (
                          <div
                            class={[
                              'view-transition-wrapper',
                              'ice-surface-card',
                              route?.meta?.fillHeight ? 'view-transition-wrapper--fill' : ''
                            ]}
                          >
                            {route?.meta?.keepAlive ? (
                              <KeepAlive><Component key={routeViewKey.value} /></KeepAlive>
                            ) : (
                              <Component key={routeViewKey.value} />
                            )}
                          </div>
                        )
                      }
                    }}
                  />
                </div>
              </section>
            </div>
          )}
        </>
        )
    }
  }
)