import { computed, defineComponent } from 'vue'
import './style.scss'
import { CommonWidgetPropsDefine } from '../../../../types/widget'

export default defineComponent({
  name: 'w_rich-text',
  props: CommonWidgetPropsDefine,
  setup(props) {
    const hasNoContent = computed(() => !(props.value?.length > 0))
    return () => {
      return (
        <div class="w_rich-text">
          <div class="w_rich-text__toolbar">
            <span>富文本编辑器已移除</span>
          </div>
          {!hasNoContent.value && (
            <div class="w_rich-text__preview ui-scrollbar">
              <div class="w_rich-text__content" v-html={props.value}></div>
            </div>
          )}
        </div>
      )
    }
  }
})
