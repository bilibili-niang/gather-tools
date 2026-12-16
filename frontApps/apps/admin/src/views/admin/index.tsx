/**
 * 资源运营父级页（/admin）：为 views/admin 目录下的页面（网盘资源爬取/分享管理/条目管理/资源审查/标签管理/资源健康度/侵权投诉）
 * 提供菜单分组名，进入即跳组内首个子路由（网盘资源爬取）。
 * 2026-11-10 菜单语义化拆分：市场情报七页迁出至 views/market、定时任务迁出至 views/workflow/cron，
 * 见 .docs/11-10/运营管理菜单语义化拆分需求.md
 */
import { defineComponent } from "vue";
import type { RouteMeta } from "@/router/routeMeta";

export const routeMeta: RouteMeta = {
  title: "资源运营",
  icon: "analysis",
  order: 10,
  requiresAuth: true,
  role: "admin",
  // 留空字符串表示自动跳转到本目录排序最靠前的子路由（auto.ts redirect 机制）
  redirect: ""
};

export default defineComponent({
  name: "AdminIndex",
  setup() {
    return () => null;
  }
});
