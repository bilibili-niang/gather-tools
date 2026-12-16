/**
 * ExpandReveal - 通用「展开 / 收起」高度动画容器
 *
 * 用法：把只在展开态出现的内容放进默认插槽，`open` 控制展开；
 * 收起时内容仍挂载（占 0 高度并裁切），因此高度可平滑过渡，不会闪断。
 *
 * 实现：grid-template-rows 0fr → 1fr + 内层 overflow: hidden，
 * 纯 CSS 过渡，无需测量内容高度，内容高度变化（如图片加载）也能自适应。
 */
import { defineComponent } from "vue";
import "./style.scss";

export default defineComponent({
  name: "ExpandReveal",
  props: {
    open: { type: Boolean, default: false },
    className: { type: String, default: "" },
  },
  setup(props, { slots }) {
    return () => (
      <div
        class={["expand-reveal", props.open ? "expand-reveal--open" : "", props.className]}
        aria-hidden={props.open ? undefined : "true"}
      >
        <div class="expand-reveal__inner">{slots.default?.()}</div>
      </div>
    );
  },
});
