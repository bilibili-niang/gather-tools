import { computed, defineComponent, ref, Transition } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button } from '@pkg/ui'
import { useRouter } from 'vue-router'
import AppUserDropdown from '../appUserDropdown'
import MessageBell from '@/components/MessageBell'
import ToolMegaMenu from './ToolMegaMenu'
import { LANDING_BRAND_NAME, NAV_CONFIG, navRoutePrefix, type NavItem } from '@/constants'
import { TOOL_REGISTRY, TOOL_CATEGORIES, isToolAvailable } from '@/constants/tools'
import { openLoginModal, registerVisible, ensureRegisterModal } from '@/composables/authFlow'
import { useLoginGuard } from '@pkg/core'
import { useUserDropdown } from '@/composables/useUserDropdown'
import ThemeColorPicker from '@/components/themeColorPicker'
import ThemeToggle from '@/components/themeToggle'
import LocaleToggle from '@/components/localeToggle'
import GithubLink from '@/components/githubLink'
import { RoutePath, scrollToTop } from '@/router/jump'
import './LandingHeader.scss'

export default defineComponent({
  name: 'LandingHeader',
  props: {
    // 登录页等场景隐藏「登录/注册」入口，避免与当前页面功能重复
    hideAuthActions: { type: Boolean, default: false }
  },
  setup(props) {
    const { t } = useI18n()
    const router = useRouter()
    const { auth } = useUserDropdown()
    const { requireLogin } = useLoginGuard()
    const mobileMenuOpen = ref(false)

    const currentPath = computed(() => router.currentRoute.value.path)

    const visibleItems = NAV_CONFIG.filter((item) => item.visible !== false)
    const mainItems = visibleItems.filter((item) => item.group === 'main')
    const toolItems = visibleItems.filter((item) => item.group === 'tool')

    // 当前页高亮: 按路由首段前缀匹配(/share/detail 也点亮网盘分享项)
    const isItemActive = (item: NavItem) => {
      return currentPath.value.startsWith(navRoutePrefix(item.path))
    }

    // header 主题皮肤: 仅精确命中配置路径时生效, 与高亮的前缀匹配区分
    const headerSkin = computed(() =>
      visibleItems.find((item) => item.path === currentPath.value)?.headerSkin
    )

    const handleNavClick = (item: NavItem) => {
      // 标记 requiresLogin 的项:未登录先弹登录弹窗,登录成功后再跳转,避免落进登录页
      if (item.requiresLogin) {
        // requireLogin 契约是 () => void | Promise<void>，async 包裹丢弃 push 的 NavigationFailure 返回值
        requireLogin(async () => {
          await router.push(item.path)
        })
      } else {
        router.push(item.path)
      }
      mobileMenuOpen.value = false
    }

    const goToLanding = () => {
      if (currentPath.value === RoutePath.LANDING) {
        scrollToTop()
      } else {
        router.push(RoutePath.LANDING)
      }
      mobileMenuOpen.value = false
    }

    const renderNavItem = (item: NavItem) => (
      <button
        key={item.key}
        class={['landing-header__nav-item', { 'is-active': isItemActive(item) }]}
        onClick={() => handleNavClick(item)}
      >
        {t(item.labelKey)}
      </button>
    )

    const renderMobileMenuItem = (item: NavItem) => (
      <button
        key={item.key}
        class="landing-header__mobile-menu-item"
        onClick={() => handleNavClick(item)}
      >
        {t(item.labelKey)}
      </button>
    )

    // —— 移动端工具分类手风琴（FR-A13）：注册表驱动，默认折叠 ——
    const expandedCategories = ref<Record<string, boolean>>({})
    const toggleCategory = (category: string) => {
      expandedCategories.value = { ...expandedCategories.value, [category]: !expandedCategories.value[category] }
    }
    const goTool = (key: string) => {
      router.push(`/tools/${key}`)
      mobileMenuOpen.value = false
    }
    const renderMobileToolAccordion = () => (
      <>
        <div class="landing-header__mobile-menu-group-title">{t('sharePublic.landing.classicGroup')}</div>
        {toolItems.map(renderMobileMenuItem)}
        <div class="landing-header__mobile-menu-group-title">{t('tools.ui.megaTrigger')}（{TOOL_REGISTRY.filter(isToolAvailable).length}）</div>
        {TOOL_CATEGORIES.map((category) => {
          const tools = TOOL_REGISTRY.filter((item) => item.category === category.label)
          const opened = !!expandedCategories.value[category.key]
          return (
            <div key={category.key} class="landing-header__mobile-cat">
              <button
                class={['landing-header__mobile-cat-toggle', { 'is-open': opened }]}
                onClick={() => toggleCategory(category.key)}
              >
                {t(`tools.category.${category.key}`)}
                <span class="landing-header__mobile-cat-meta">{tools.filter(isToolAvailable).length}/{tools.length}</span>
                <span class="landing-header__mobile-cat-caret">▾</span>
              </button>
              {opened ? (
                <div class="landing-header__mobile-cat-body">
                  {tools.map((tool) =>
                    isToolAvailable(tool) ? (
                      <button
                        key={tool.key}
                        class="landing-header__mobile-menu-item"
                        onClick={() => goTool(tool.key)}
                      >
                        {t(tool.labelKey)}
                      </button>
                    ) : (
                      <span key={tool.key} class="landing-header__mobile-cat-planned">
                        {t(tool.labelKey)}（{t('tools.ui.plannedBadge')}）
                      </span>
                    )
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
      </>
    )

    return () => (
      <header class={{
        'landing-header': true,
        'landing-header--share': headerSkin.value === 'share',
      }}>
        <div class="landing-header__inner">
          {/* Logo */}
          <div class="landing-header__logo" onClick={goToLanding}>
            <span class="landing-header__logo-text">{LANDING_BRAND_NAME}</span>
          </div>

          {/* Nav */}
          <nav class="landing-header__nav">
            {mainItems.map(renderNavItem)}

            {/* 工具 hover 大卡片（ToolMegaMenu，注册表驱动 FR-A10~A14） */}
            <ToolMegaMenu
              classicItems={toolItems.map((item) => ({ key: item.key, label: item.label, labelKey: item.labelKey, path: item.path }))}
              active={toolItems.some(isItemActive)}
            />
          </nav>

          {/* User area */}
          <div class="landing-header__user">
            {/* 项目 GitHub 仓库入口（12-17 需求）：语言切换左侧 */}
            <GithubLink />
            {/* 语言切换（.docs/11-25 多语言需求）：三语原生名不随界面翻译 */}
            <LocaleToggle />
            {/* 消息盒子铃铛（0925 用户需求：所有页面 header 展示）——登录后可见，任务回执按人投递 */}
            {auth.isLogin && <MessageBell />}
            <AppUserDropdown />
            {!auth.isLogin && !props.hideAuthActions && (
              <div class="landing-header__guest-actions">
                <ThemeToggle compact />
                <ThemeColorPicker />
                <div class="landing-header__auth">
                  <Button variant="text" onClick={() => openLoginModal()}>
                    {t('sharePublic.landing.login')}
                  </Button>
                  <Button
                    type="primary"
                    onClick={() => {
                      registerVisible.value = true
                      ensureRegisterModal()
                    }}
                  >
                    {t('sharePublic.landing.register')}
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Mobile menu toggle */}
          <button
            class="landing-header__mobile-toggle"
            onClick={() => mobileMenuOpen.value = !mobileMenuOpen.value}
            aria-label={t('sharePublic.landing.mobileMenu')}
          >
            <span class={`landing-header__hamburger ${mobileMenuOpen.value ? 'is-active' : ''}`} />
          </button>
        </div>

        {/* Mobile menu overlay（Transition 驱动进出场，避免瞬现瞬消失） */}
        <Transition name="landing-menu">
          {mobileMenuOpen.value && (
            <div class="landing-header__mobile-menu" onClick={() => mobileMenuOpen.value = false}>
              <div class="landing-header__mobile-menu-inner" onClick={(e) => e.stopPropagation()}>
                {mainItems.map(renderMobileMenuItem)}
                {renderMobileToolAccordion()}
              </div>
            </div>
          )}
        </Transition>
      </header>
    )
  }
})
