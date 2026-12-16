import { defineComponent } from 'vue'
import { Transfer as AntTransfer } from 'ant-design-vue'

export default defineComponent({
  name: 'Transfer',
  setup(_props, { attrs, slots }) {
    return () => <AntTransfer {...attrs} v-slots={slots} />
  }
})
