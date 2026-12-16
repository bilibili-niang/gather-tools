import { defineComponent } from 'vue'
import { Table as AntTable } from 'ant-design-vue'
import './index.scss'

export default defineComponent({
  name: 'Table',
  setup(_props, { attrs, slots }) {
    return () => <AntTable {...attrs} v-slots={slots} />
  }
})
