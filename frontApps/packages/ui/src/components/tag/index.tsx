import { defineComponent, type Slots } from 'vue'
import { Tag as AntTag } from 'ant-design-vue'
import './style.scss'

export default defineComponent({
  name: 'UiTag',
  props: {
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    },
    size: {
      type: String as () => 'default' | 'small',
      default: 'default'
    }
  },
  setup(props, { attrs, slots }: { attrs: Record<string, unknown>; slots: Slots }) {
    const className = attrs?.class as any
    const effectClass = props.effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null
    const sizeClass = props.size === 'small' ? 'ice-tag-sm' : null
    // color="primary" 是主题变体：antd 预设色板不随主题联动，拦截后走 CSS 变量类
    const { color, ...restAttrs } = attrs as { color?: string }
    const isPrimary = color === 'primary'
    return () => (
      <AntTag
        {...restAttrs}
        color={isPrimary ? undefined : color}
        class={[className, sizeClass, effectClass, isPrimary ? 'ice-tag-primary' : null]}
        v-slots={slots}
      />
    )
  }
})
