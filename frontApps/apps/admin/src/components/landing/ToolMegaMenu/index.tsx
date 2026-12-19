import { defineComponent, ref, onBeforeUnmount, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { UiAntIcon } from '@pkg/ui'
import { TOOL_REGISTRY, TOOL_CATEGORIES, isToolAvailable } from '@/constants/tools'
import './index.scss'

export interface MegaClassicItem {
  key: string
  label: string
  labelKey: string
  path: string
}

/** 展开意图延迟（FR-A11）：hover 展开防误触 */
const OPEN_DELAY_MS = 120
const CLOSE_DELAY_MS = 200

/**
 * Header「工具」hover 展开大卡片（FR-A10~A14）：
 * - 数据源 = TOOL_REGISTRY 单一来源，成百上千工具规模可行（首 hover 挂载 + 限高滚动）
 * - 置顶「站内经典」区承载 NAV_CONFIG tool 组存量（天气/节假日/资源榜单）
 * - hover intent(120/200ms)、Esc/点外关闭、按钮触发可键盘达
 * - 移动端不渲染本组件（LandingHeader 移动菜单走分类手风琴）
 */
export default defineComponent({
  name: 'ToolMegaMenu',
  props: {
    classicItems: { type: Array as PropType<MegaClassicItem[]>, default: () => [] },
    active: { type: Boolean, default: false }
  },
  setup(props) {
    // ---- 状态：显隐 / 惰性挂载标志 / 展开收起定时器 ----
    const { t } = useI18n()
    const router = useRouter()
    const rootEl = ref<HTMLElement | null>(null)
    const visible = ref(false)
    /** 惰性挂载：首次展开才渲染面板内容，首屏零开销（FR-A11） */
    const openedOnce = ref(false)
    let openTimer = 0
    let closeTimer = 0

    const clearTimers = () => {
      window.clearTimeout(openTimer)
      window.clearTimeout(closeTimer)
    }
    const scheduleOpen = () => {
      window.clearTimeout(closeTimer)
      openTimer = window.setTimeout(() => {
        visible.value = true
        openedOnce.value = true
      }, OPEN_DELAY_MS)
    }
    const scheduleClose = () => {
      window.clearTimeout(openTimer)
      closeTimer = window.setTimeout(() => (visible.value = false), CLOSE_DELAY_MS)
    }
    const toggle = () => {
      clearTimers()
      visible.value = !visible.value
      if (visible.value) openedOnce.value = true
    }

    // ---- 外部交互：点击外部 / Esc 关闭 + 全局监听与卸载清理 ----
    const onDocMouseDown = (e: MouseEvent) => {
      if (visible.value && rootEl.value && !rootEl.value.contains(e.target as Node)) {
        visible.value = false
      }
    }
    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && visible.value) visible.value = false
    }
    window.addEventListener('mousedown', onDocMouseDown)
    window.addEventListener('keydown', onKeydown)
    onBeforeUnmount(() => {
      clearTimers()
      window.removeEventListener('mousedown', onDocMouseDown)
      window.removeEventListener('keydown', onKeydown)
    })

    // ---- 跳转 / 键盘聚焦 / 工具分组派生 / 主渲染 ----
    const go = (path: string) => {
      visible.value = false
      router.push(path)
    }
    const focusFirstItem = () => {
      openedOnce.value = true
      visible.value = true
      requestAnimationFrame(() => {
        const first = rootEl.value?.querySelector<HTMLElement>('.tool-mega__item:not(.tool-mega__item--planned)')
        first?.focus()
      })
    }

    const grouped = TOOL_CATEGORIES.map((category) => ({
      category,
      tools: TOOL_REGISTRY.filter((item) => item.category === category.label)
    }))

    return () => (
      <div
        ref={rootEl}
        class={['landing-header__dropdown', 'tool-mega', { 'is-open': visible.value }]}
        onMouseenter={scheduleOpen}
        onMouseleave={scheduleClose}
      >
        <button
          class={['landing-header__nav-item', { 'is-active': props.active }]}
          aria-haspopup="true"
          aria-expanded={visible.value}
          onClick={toggle}
          onKeydown={(e: KeyboardEvent) => {
            if (e.key === 'ArrowDown' || (e.key === 'Enter' && !visible.value)) {
              e.preventDefault()
              focusFirstItem()
            }
          }}
        >
          {t('tools.ui.megaTrigger')}
          <span class="landing-header__dropdown-caret">▾</span>
        </button>

        {openedOnce.value ? (
          <div class="tool-mega__panel" role="menu" aria-label={t('tools.uiShell.megaNavAria')}>
            {props.classicItems.length ? (
              <div class="tool-mega__classic">
                {props.classicItems.map((item) => (
                  <button key={item.key} class="tool-mega__classic-item" role="menuitem" onClick={() => go(item.path)}>
                    <span class="tool-mega__classic-star">⭐</span>
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            ) : null}

            <div class="tool-mega__columns">
              {grouped.map((group) => (
                <div key={group.category.key} class="tool-mega__group">
                  <div class="tool-mega__group-title">
                    {t(`tools.category.${group.category.key}`)}
                    <span class="tool-mega__group-count">{group.tools.length}</span>
                  </div>
                  {group.tools.map((tool) => {
                    const available = isToolAvailable(tool)
                    return available ? (
                      <button
                        key={tool.key}
                        class="tool-mega__item"
                        role="menuitem"
                        onClick={() => go(`/tools/${tool.key}`)}
                      >
                        <UiAntIcon name={tool.icon} />
                        {t(tool.labelKey)}
                      </button>
                    ) : (
                      <span key={tool.key} class="tool-mega__item tool-mega__item--planned" title={t('tools.ui.planned', { wave: tool.wave })}>
                        <UiAntIcon name={tool.icon} />
                        {t(tool.labelKey)}
                      </span>
                    )
                  })}
                </div>
              ))}
            </div>

            <div class="tool-mega__footer">
              <button class="tool-mega__all" role="menuitem" onClick={() => go('/tools')}>
                {t('tools.ui.megaAll', { total: TOOL_REGISTRY.length })}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    )
  }
})
