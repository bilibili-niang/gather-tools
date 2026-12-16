import './index.scss'
import { defineComponent } from 'vue'
import { Radio as AntRadio } from 'ant-design-vue'

const Radio = defineComponent({
  name: 'UiRadio',
  props: {
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    }
  },
  setup(props, { attrs, slots }) {
    const className = attrs?.class as any
    const effectClass = props.effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null
    return () => <AntRadio {...attrs} class={[className, effectClass]} v-slots={slots} />
  }
})

// 透传 antd Radio 的子组件（Group / Button），让 <Radio.Group>、<Radio.Button> 能正常使用
;(Radio as any).Group = AntRadio.Group
;(Radio as any).Button = AntRadio.Button

export default Radio
