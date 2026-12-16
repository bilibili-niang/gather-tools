import { defineComponent } from 'vue'
import { Tooltip as AntTooltip } from 'ant-design-vue'

export default defineComponent({
  name: 'UiTooltip',
  props: {
    overlayClassName: {
      type: String,
      default: ''
    }
  },
  setup(props, { slots, attrs }) {
    return () => (
      <AntTooltip
        {...attrs}
        overlayClassName={['ui-tooltip-overlay', props.overlayClassName].filter(Boolean).join(' ')}
        v-slots={slots}
      />
    )
  }
})
