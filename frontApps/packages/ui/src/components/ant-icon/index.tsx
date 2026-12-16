import { defineComponent, h, type PropType } from 'vue'
import * as AntIcons from '@ant-design/icons-vue'

type AntIconName = keyof typeof AntIcons

export default defineComponent({
  name: 'UiAntIcon',
  props: {
    name: {
      type: String as PropType<AntIconName>,
      required: true
    }
  },
  setup(props, { attrs, slots }) {
    return () => {
      const IconComponent = (AntIcons as Record<string, any>)[props.name]
      if (!IconComponent) return null
      return h(IconComponent, attrs, slots)
    }
  }
})
