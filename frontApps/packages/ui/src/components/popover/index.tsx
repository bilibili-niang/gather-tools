import { defineComponent } from 'vue'
import { Popover as AntPopover } from 'ant-design-vue'

export default defineComponent({
  name: 'Popover',
  setup(_props, { attrs, slots }) {
    return () => <AntPopover {...attrs} v-slots={slots} />
  }
})
