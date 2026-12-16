/**
 * 市场情报父级页（/market）：为 views/market 目录下的页面（标的池/市场自选/行情图表/事件时间轴/研判记录/市场新闻/订阅设置）
 * 提供菜单分组名，进入即跳组内首个子路由（标的池）。
 * 2026-11-10 菜单语义化拆分：自原「运营管理」组迁出独立成域，见 .docs/11-10/运营管理菜单语义化拆分需求.md
 */
import { defineComponent } from "vue";
import type { RouteMeta } from "@/router/routeMeta";

export const routeMeta: RouteMeta = {
  title: "市场情报",
  icon: "trend-two",
  order: 11,
  requiresAuth: true,
  role: "admin",
  // 留空字符串表示自动跳转到本目录排序最靠前的子路由（auto.ts redirect 机制）
  redirect: ""
};

export default defineComponent({
  name: "MarketIndex",
  setup() {
    return () => null;
  }
});
