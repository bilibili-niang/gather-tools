/**
 * Empty 默认插图：小黑 IP 空态插画
 * 小黑（黑色实心 + 白点眼 + 细腿）掀开空箱子查看，里面什么都没有
 * 颜色全部走主题变量，深浅色自适应
 */
import { defineComponent } from 'vue'

export default defineComponent({
  name: 'IceEmptyImage',
  props: {
    // 紧凑变体：Table/Select 等组件内置空态使用（对齐 antd SIMPLE 尺寸）
    small: { type: Boolean, default: false }
  },
  setup(props) {
    return () => (
      <svg
        class={['ice-empty-image', { 'ice-empty-image-sm': props.small }]}
        viewBox="0 0 180 140"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* 空箱子：敞开的盒身 */}
        <path
          class="ice-empty-image-box"
          d="M52 84 L52 116 Q52 122 58 122 L122 122 Q128 122 128 116 L128 84"
        />
        {/* 掀开的盒盖 */}
        <path
          class="ice-empty-image-box"
          d="M46 86 L54 62 Q56 57 62 59 L118 59 Q124 57 126 62 L134 86"
        />
        {/* 箱内虚线：表示空 */}
        <path
          class="ice-empty-image-dash"
          d="M62 84 L118 84"
          stroke-dasharray="5 6"
        />
        {/* 小黑：黑色实心身体，从箱后探出，细腿踩地 */}
        <path
          class="ice-empty-image-body"
          d="M84 52 Q82 38 90 34 Q99 29 106 35 Q112 40 110 52 Q109 62 106 68 L88 68 Q85 60 84 52 Z"
        />
        {/* 白点眼（表情空、呆） */}
        <circle class="ice-empty-image-eye" cx="93" cy="44" r="2.4" />
        <circle class="ice-empty-image-eye" cx="102" cy="43" r="2.4" />
        {/* 细腿 */}
        <path class="ice-empty-image-limb" d="M92 68 L91 82" />
        <path class="ice-empty-image-limb" d="M104 68 L106 82" />
        {/* 细胳膊：一只扶盒盖 */}
        <path class="ice-empty-image-limb" d="M110 44 Q120 48 124 58" />
        {/* 地面短线 */}
        <path class="ice-empty-image-ground" d="M40 122 L48 122" />
        <path class="ice-empty-image-ground" d="M132 122 L142 122" />
      </svg>
    )
  }
})
