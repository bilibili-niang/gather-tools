/**
 * 工作流编排父级页（/workflow）：自动落在二级菜单组的父级，进入即跳工作流列表。
 */
import { defineComponent } from "vue";
import { useRouter } from "vue-router";
import type { RouteMeta } from "@/router/routeMeta";

export const routeMeta: RouteMeta = {
  title: "工作流编排",
  icon: "round-circle",
  order: 6,
  requiresAuth: true,
  role: "admin",
  hideInMenu: false
};

export default defineComponent({
  name: "WorkflowIndex",
  setup() {
    const router = useRouter();
    void router.replace("/workflow/list");
    return () => null;
  }
});
