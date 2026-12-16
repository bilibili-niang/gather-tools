import { defineComponent, h } from 'vue'
import { TimePicker as AntTimePicker, type TimePickerProps } from 'ant-design-vue'
import './style.scss'

export default defineComponent({
  name: 'UiTimePicker',
  inheritAttrs: false,
  props: {
    ...(AntTimePicker as any).props
  },
  setup(props, { attrs, slots }) {
    return () => {
      const className = attrs.class as any
      return h(
        AntTimePicker as any,
        {
          ...props,
          ...attrs,
          class: [className, 'ui-time-picker']
        },
        slots
      )
    }
  }
})

export { type TimePickerProps }
