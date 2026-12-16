import { defineComponent } from 'vue'
import { Select as AntSelect, type SelectProps } from 'ant-design-vue'
import './style.scss'

export default defineComponent({
  name: 'UiSelect',
  props: {
    // JSX 里 v-model={x} 编译为 modelValue；antd Select 只认 value/onUpdate:value，
    // 这里对齐 Input 封装做映射，否则 v-model 是死绑定（初始值不显示、回显失效）
    modelValue: { type: [String, Number, Array] as any, default: undefined },
    popupClassName: { type: String, default: '' },
    dropdownClassName: { type: String, default: '' },
    // 无障碍：底层 antd Select 的 aria 透传链在 BaseSelect→Selector 处断开，
    // aria-label 作为 attrs 到不了内部 combobox input。这里声明式接收，
    // 经 vnode 钩子写到 input（读屏用户才能识别每个筛选框，WCAG 2.2 4.1.2）
    ariaLabel: { type: String, default: '' }
  },
  emits: ['update:modelValue'],
  setup(props, { emit, attrs, slots }) {
    const className = attrs?.class as any
    const popupClass = [props.popupClassName, props.dropdownClassName, 'ui-liquid-glass-popup'].filter(Boolean).join(' ')
    const onUpdateValue = (val: any) => emit('update:modelValue', val)

    // vnode.el = AntSelect 根 DOM；内部 combobox input 由 antd 自行渲染，
    // 挂载/更新后按 selector 前缀查找并写入 aria-label
    const applyAriaLabel = (el: any) => {
      if (!el || !props.ariaLabel) return
      const input = el.querySelector?.('input[role="combobox"]')
      if (input) input.setAttribute('aria-label', props.ariaLabel)
    }

    return () => {
      try {
        return (
          <AntSelect
            class={[className, 'ui-liquid-glass-surface']}
            popupClassName={popupClass}
            value={props.modelValue}
            onUpdate:value={onUpdateValue}
            onVnodeMounted={(vnode: any) => applyAriaLabel(vnode.el)}
            onVnodeUpdated={(vnode: any) => applyAriaLabel(vnode.el)}
            {...attrs}
            v-slots={slots}
          />
        )
      } catch (e) {
        console.error('[UiSelect] render error:', e, 'attrs:', attrs)
        return null
      }
    }
  }
})

export { type SelectProps }
