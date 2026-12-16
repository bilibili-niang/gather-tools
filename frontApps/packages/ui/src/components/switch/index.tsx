import { Switch, type SwitchProps } from 'ant-design-vue'
import './style.scss'

import { defineComponent, ref } from 'vue'
import { PREFIX_CLS } from '@pkg/config'

export default defineComponent<SwitchProps>({
  name: `${PREFIX_CLS}-switch`,
  props: {
    ...Switch.props,
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    }
  },
  setup(props, { attrs }) {
    const loadingRef = ref(false)
    const handleChange = async (checked: any, e: Event) => {
      loadingRef.value = true
      try {
        await props.onChange?.(checked, e)
        loadingRef.value = false
      } catch (err) {
        loadingRef.value = false
      }
    }
    return () => {
      const { onChange, loading, effect, ...nativeProps } = props as any
      const className = attrs?.class as any
      const effectClass = effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null
      return <Switch {...nativeProps} class={[className, effectClass]} loading={loading ?? loadingRef.value} onChange={handleChange}/>
    }
  }
})
