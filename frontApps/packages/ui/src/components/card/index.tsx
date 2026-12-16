import { defineComponent } from 'vue'
import { Card as AntCard } from 'ant-design-vue'
import './index.scss'

export default defineComponent({
  name: 'Card',
  setup(_props, { attrs, slots }) {
    return () => <AntCard {...attrs} v-slots={slots} />
  }
})
