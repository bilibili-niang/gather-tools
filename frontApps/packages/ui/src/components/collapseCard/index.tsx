import './style.scss'
import { defineComponent, ref, type VNode } from 'vue'

/**
 * CollapseCard 可折叠卡片（ice- 主题链路）：
 * 头部点击区域 + 可折叠面板，面板高度走 grid-template-rows 0fr↔1fr 过渡
 * （纯 CSS 动画，无需 JS 测量内容高度，内容自适应）。
 *
 * 受控/非受控双模式：
 * - 传 expanded 即受控（配合 onToggle 同步业务状态，如消息面板的 expandedId + 懒加载）；
 * - 不传则内部自管理（defaultExpanded 定初值）。
 *
 * 收起动画细节：业务收起时通常会同步清空展开区内容，为让「收起」有内容可收，
 * 组件缓存最近一次非空展开内容用于收起过渡，过渡完成后内容保留在 0 高面板内不可见。
 */
export default defineComponent({
  name: 'CollapseCard',
  props: {
    /** 受控展开态；不传则为非受控 */
    expanded: { type: Boolean, default: undefined },
    /** 非受控模式的初始展开态 */
    defaultExpanded: { type: Boolean, default: false },
    disabled: { type: Boolean, default: false }
  },
  emits: {
    /** 展开态变化：回抛目标状态 */
    toggle: (_expanded: boolean) => true
  },
  setup(props, { slots, emit, attrs }) {
    const inner = ref(props.defaultExpanded ?? false)
    const isControlled = () => props.expanded !== undefined
    const current = () => (isControlled() ? !!props.expanded : inner.value)

    // 业务 class 与组件基类合并；attrs 中剥离 class 后再透传，
    // 防止 spread 把基类覆盖掉（class 合并语义在不同 JSX 转译路径下不一致，显式化最稳）
    const { class: bizClass, ...restAttrs } = attrs as Record<string, any>
    const baseClass = ['ice-collapse-card', bizClass]

    const cachedExpand: VNode[] = []

    const toggle = () => {
      if (props.disabled) return
      const next = !current()
      if (!isControlled()) inner.value = next
      emit('toggle', next)
    }

    const renderExpand = () => {
      const c = slots.expand?.() ?? null
      // 插槽可能返回单 vnode 或数组（手写函数 slot 两种形态都有），统一归一
      const list = Array.isArray(c) ? c : c != null ? [c] : []
      const has = list.some(v => v && (typeof v !== 'object' || (v as any).type !== null))
      if (has) cachedExpand.splice(0, cachedExpand.length, ...list)
      // 业务收起会同步清空插槽，此处回放最近一次内容，让收起过渡有内容可收（0 高面板内不可见）
      return cachedExpand
    }

    return () => (
      <div
        class={[...baseClass, { 'ice-collapse-card--expanded': current() }]}
        {...restAttrs}
      >
        <div
          class="ice-collapse-card__header"
          role="button"
          tabindex={props.disabled ? -1 : 0}
          aria-expanded={current()}
          onClick={toggle}
          onKeydown={(e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggle()
            }
          }}
        >
          {slots.default?.()}
        </div>
        <div class="ice-collapse-card__panel" aria-hidden={!current()}>
          <div class="ice-collapse-card__panel-inner">{renderExpand()}</div>
        </div>
      </div>
    )
  }
})
