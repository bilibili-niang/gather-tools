import './style.scss'
import { defineComponent } from 'vue'
import { Slider as AntSlider } from 'ant-design-vue'
import { PREFIX_CLS } from '@pkg/config'

export default defineComponent({
  name: `${PREFIX_CLS}-slider`,
  // 透传 Antd Slider 的属性，保持行为一致
  props: {
    ...(AntSlider as any).props,
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    }
  },
  setup(props, { attrs, slots }) {
    const className = attrs?.class as any
    return () => {
      const { effect, ...nativeProps } = props as any
      return (
        <AntSlider {...nativeProps} {...attrs} class={[className, effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null]}>
          {slots.default?.()}
        </AntSlider>
      )
    }
  }
})
