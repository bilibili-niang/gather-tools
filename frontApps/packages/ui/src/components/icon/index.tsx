import { PREFIX_CLS } from '@pkg/config'
import { defineComponent, type HTMLAttributes, type PropType } from 'vue'
import './icon.js'
import './style.scss'

export type IconNames =
  | (string & {})
  | 'add'
  | 'analysis'
  | 'arrow-down'
  | 'arrow-up'
  | 'back'
  | 'back-one'
  | 'border-radius'
  | 'border-radius-all'
  | 'box'
  | 'folder-arrow'
  | 'close'
  | 'horizontal'
  | 'vertical'
  | 'copy'
  | 'visible'
  | 'data-user'
  | 'hidden'
  | 'lock'
  | 'unlock'
  | 'left'
  | 'menu'
  | 'more'
  | 'more2'
  | 'notebook-and-pen'
  | 'ok-bold'
  | 'platte'
  | 'preview'
  | 'return'
  | 'right'
  | 'right-solid'
  | 'round-circle'
  | 'sort-fill'
  | 'seeting'
  | 'stickers'
  | 'tag-delete'
  | 'trend-two'
  | 'user-positioning'
  | 'zoom-in'
  | 'zoom-out'
  | 'delete'
  | 'download'
  | 'down'
  | 'down-solid'
  | 'error-fill'
  | 'warn-fill'
  | 'search'
  | 'error-bold'
  | 'settings'
  | 'image-add'

export default defineComponent({
  functional: true,
  props: {
    name: {
      type: String as PropType<IconNames>
    },
    onClick: {
      type: Function as PropType<HTMLAttributes['onClick']>
    },
    prefix: {
      type: String,
      default: 'icon'
    }
  },
  setup(props) {
    return () => {
      return (
        <div onClick={props.onClick} class={`${PREFIX_CLS}-icon icon ${props.prefix}-${props.name}`}>
          <svg aria-hidden="true">
            <use xlinkHref={`#${props.prefix}-${props.name}`}></use>
          </svg>
        </div>
      )
    }
  }
})
