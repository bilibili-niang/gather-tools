import { defineComponent } from "vue"
import "./index.scss"

/**
 * 路由导航骨架（与 share/detail 页骨架同构：返回条 / 标题 / meta / 卡片栅格）
 * 仅在路由 chunk 加载期显示（见 composables/useRouteLoading），
 * 组件挂载后立即由页面自带骨架接管——两段视觉连续，覆盖「点进去白屏」问题。
 */
export default defineComponent({
  name: "RouteLoadingSkeleton",
  setup() {
    return () => (
      <div class="route-skeleton" aria-hidden="true">
        <div class="route-skeleton__bar route-skeleton__bar--back" />
        <div class="route-skeleton__bar route-skeleton__bar--title" />
        <div class="route-skeleton__bar route-skeleton__bar--meta" />
        <div class="route-skeleton__card" />
        <div class="route-skeleton__top">
          <div class="route-skeleton__card route-skeleton__card--media" />
          <div class="route-skeleton__card route-skeleton__card--info" />
        </div>
        <div class="route-skeleton__card route-skeleton__card--archive" />
        <div class="route-skeleton__card route-skeleton__card--tree" />
      </div>
    )
  },
})
