import './style.scss'
import { defineComponent, h } from 'vue'
import { InputNumber as AntInputNumber } from 'ant-design-vue'

export default defineComponent({
  name: 'UiInputNumber',
  props: {
    ...(AntInputNumber as any).props,
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    }
  },
  setup(props, { attrs, slots }) {
    return () => {
      const { effect, ...nativeProps } = props as any
      const className = attrs?.class as any
      const effectClass = effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null
      return h(AntInputNumber as any, { ...nativeProps, ...attrs, class: [className, effectClass] }, slots)
    }
  }
})
