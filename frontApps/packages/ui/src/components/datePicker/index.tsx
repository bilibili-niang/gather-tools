// DatePicker thin wrapper：antd CSS-in-JS 的强调色不随主题色选择器（--ice-color-primary）联动，
// 缺这个封装时 lib.ts 的 export * 兜底会裸透传 antd DatePicker，暗色露默认蓝白面板。
// 主题统一在 style.scss 以变量覆盖，组件行为不改动；秒级格式由业务侧传 format + show-time。
import { defineComponent, h } from 'vue'
import { DatePicker as AntDatePicker, type DatePickerProps } from 'ant-design-vue'
import './style.scss'

export default defineComponent({
  name: 'UiDatePicker',
  inheritAttrs: false,
  props: {
    ...(AntDatePicker as any).props
  },
  setup(props, { attrs, slots }) {
    return () => {
      const className = attrs.class as any
      return h(
        AntDatePicker as any,
        {
          ...props,
          ...attrs,
          class: [className, 'ui-date-picker']
        },
        slots
      )
    }
  }
})

export { type DatePickerProps }
