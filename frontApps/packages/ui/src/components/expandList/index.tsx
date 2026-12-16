import './style.scss'
import { defineComponent, Transition, ref } from 'vue'
import Icon from '../icon'
import gsap from 'gsap'

/** 长按触发时长（ms）；手柄热区宽度见 style.scss .sort-handle */
const LONG_PRESS_MS = 260

export default defineComponent({
  name: 'UiExpandList',
  props: {
    title: { type: String, required: true },
    icon: { type: String, default: '' },
    count: { type: Number, default: 0 },
    expanded: { type: Boolean, default: false },
    addText: { type: String, default: '添加' },
    activeId: { type: String, default: '' },
    items: { type: Array as () => Array<{ id: string, title: string, sub?: string }>, default: () => [] },
    /** 开启后子项右侧出现长按拖动手柄，排序结果经 onSort(from, to) 回调（宿主负责写回数据顺序） */
    sortable: { type: Boolean, default: false },
    onAdd: { type: Function as any, default: undefined },
    onToggle: { type: Function as any, default: undefined },
    onItemClick: { type: Function as any, default: undefined },
    onSort: { type: Function as any, default: undefined }
  },
  setup(props) {
    const toggle = (e?: any) => {
      // 无子项的分组不可展开：点击头部不响应
      if (!props.items.length) return
      props.onToggle?.()
    }
    const add = (e: any) => {
      e?.stopPropagation?.()
      props.onAdd?.()
    }
    const handleClickItem = (id: string) => {
      props.onItemClick?.(id)
    }
    const onEnter = (el: Element, done: () => void) => {
      gsap.set(el, { height: 0, opacity: 0 })
      gsap.to(el, {
        height: 'auto',
        opacity: 1,
        duration: 0.3,
        ease: 'power2.out',
        onComplete: done
      })
    }
    const onLeave = (el: Element, done: () => void) => {
      gsap.to(el, {
        height: 0,
        opacity: 0,
        duration: 0.25,
        ease: 'power2.in',
        onComplete: done
      })
    }
    const hasActiveChild = () => {
      return props.items.some(it => it.id === props.activeId)
    }

    // ---- 长按拖动排序（手柄 pointerdown 长按触发；拖动卡片跟手，其余卡片让位） ----
    const bodyRef = ref<HTMLElement | null>(null)
    const dragIndex = ref(-1)
    const dragDy = ref(0)
    const overIndex = ref(-1)
    let pressTimer: ReturnType<typeof setTimeout> | null = null
    let dragActive = false
    let startClientY = 0
    let baseTops: number[] = []
    let cardHeight = 0

    const cardEls = (): HTMLElement[] =>
      bodyRef.value ? (Array.from(bodyRef.value.querySelectorAll('.child-card')) as HTMLElement[]) : []

    const endDrag = (fire: boolean) => {
      const from = dragIndex.value
      const to = overIndex.value
      dragActive = false
      dragIndex.value = -1
      dragDy.value = 0
      overIndex.value = -1
      document.body.style.userSelect = ''
      if (pressTimer) {
        clearTimeout(pressTimer)
        pressTimer = null
      }
      if (fire && props.onSort && from >= 0 && to >= 0 && from !== to) {
        props.onSort(from, to)
      }
    }

    const onHandlePointerMove = (ev: PointerEvent) => {
      if (!dragActive) return
      ev.preventDefault()
      dragDy.value = ev.clientY - startClientY
      // 拖动卡中心当前落在哪个槽位（baseTops 为拖动开始时的静态测量值）
      const center = baseTops[dragIndex.value] + cardHeight / 2 + dragDy.value
      let target = dragIndex.value
      if (dragDy.value > 0) {
        for (let i = dragIndex.value + 1; i < baseTops.length; i++) {
          if (center > baseTops[i] + cardHeight / 2) target = i
          else break
        }
      } else if (dragDy.value < 0) {
        for (let i = dragIndex.value - 1; i >= 0; i--) {
          if (center < baseTops[i] + cardHeight / 2) target = i
          else break
        }
      }
      overIndex.value = target
    }

    const onHandlePointerUp = () => {
      endDrag(dragActive)
    }

    const onHandleDown = (e: PointerEvent, index: number) => {
      if (!props.sortable || props.items.length < 2) return
      e.stopPropagation()
      e.preventDefault()
      const cards = cardEls()
      if (cards.length < 2) return
      startClientY = e.clientY
      const bodyRect = bodyRef.value!.getBoundingClientRect()
      baseTops = cards.map(c => c.getBoundingClientRect().top - bodyRect.top)
      cardHeight = cards[0].offsetHeight
      const handle = e.currentTarget as HTMLElement
      // 长按达标进入拖动态；未达标松手视为误触（无任何动作）
      pressTimer = setTimeout(() => {
        dragActive = true
        dragIndex.value = index
        overIndex.value = index
        document.body.style.userSelect = 'none'
        try {
          handle.setPointerCapture(e.pointerId)
        } catch { /* 部分环境无 capture，降级 window 监听已覆盖 */ }
      }, LONG_PRESS_MS)
      const onMove = (ev: PointerEvent) => onHandlePointerMove(ev)
      const onUp = () => {
        const wasDragging = dragActive
        if (pressTimer) {
          clearTimeout(pressTimer)
          pressTimer = null
        }
        if (wasDragging) endDrag(true)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove, { passive: false })
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }

    /** 非拖动卡的让位偏移：被拖卡跨过的区间整体平移一个卡位 */
    const offsetFor = (i: number): number => {
      if (!dragActive || dragIndex.value < 0 || i === dragIndex.value) return 0
      const from = dragIndex.value
      const to = overIndex.value
      if (from < to && i > from && i <= to) return -cardHeight
      if (to < from && i >= to && i < from) return cardHeight
      return 0
    }

    return () => (
      <div class={`ui-expand-list ${hasActiveChild() ? 'has-active-child' : ''}`}>
        <div class="ui-expand-list__header" onClick={toggle}>
          <div class="prefix">
            {props.icon && <span class="prefix-icon"><Icon name={props.icon as any} /></span>}
            <span class="title">{props.title}</span>
          </div>
          <div class="suffix">
            {props.count > 0 && <span class="suffix-badge">{props.count}</span>}
            <span class="add-action" onClick={add}>+ {props.addText}</span>
          </div>
          {/* 预览条：始终渲染，通过 CSS 类控制显隐，实现平滑过渡 */}
          {props.count > 0 && (
            <div class={`ui-expand-list__preview ${props.expanded ? 'is-expanded' : ''}`} />
          )}
        </div>
        <Transition
          onEnter={onEnter}
          onLeave={onLeave}
          css={false}
        >
          {props.expanded && props.items.length ? (
            <div class="ui-expand-list__body" ref={bodyRef}>
              {props.items.map((it, index) => (
                <div
                  class={[
                    `child-card`,
                    {
                      'is-active': props.activeId === it.id,
                      'is-dragging': dragIndex.value === index
                    }
                  ]}
                  key={it.id}
                  data-id={it.id}
                  style={dragIndex.value === index ? { transform: `translateY(${dragDy.value}px)` } : { transform: `translateY(${offsetFor(index)}px)` }}
                  onClick={(e) => { e.stopPropagation(); handleClickItem(it.id) }}
                >
                  <div class="child-title">{it.title || '未命名'}</div>
                  {it.sub && <div class="child-sub">{it.sub}</div>}
                  {props.sortable && props.items.length > 1 && (
                    <span
                      class="sort-handle"
                      title="长按拖动排序"
                      onPointerdown={(e: PointerEvent) => onHandleDown(e, index)}
                      onClick={(e: MouseEvent) => e.stopPropagation()}
                    />
                  )}
                </div>
              ))}
            </div>
          ) : null}
        </Transition>
      </div>
    )
  }
})
