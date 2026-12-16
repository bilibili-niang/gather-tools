import { defineComponent } from 'vue'
import { Empty } from 'ant-design-vue'
import EmptyImage from './Image'
import './index.scss'

// 包装 ant-design-vue Empty：默认插图替换为本项目小黑插画
// 调用方传入 image prop / image slot 时不覆盖，保持原行为
export default defineComponent({
  name: 'IceEmpty',
  inheritAttrs: false,
  setup(_, { slots, attrs }) {
    return () => {
      const mergedSlots = { ...slots }
      if (!slots.image && !attrs.image) {
        mergedSlots.image = () => [<EmptyImage />]
      }
      return <Empty {...attrs} v-slots={mergedSlots} />
    }
  }
})
