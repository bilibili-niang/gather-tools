/**
 * Share Index - 资源分享主页（一级菜单入口）
 *
 * Story: 5.1-admin-menu-and-routes（菜单挂载）
 * 重定向到 /share/home
 */

import { defineComponent, onMounted } from 'vue'
import { useI18n } from "vue-i18n";
import { useRouter } from 'vue-router'
import type { RouteMeta } from '@/router/routeMeta'

export const routeMeta: RouteMeta = {
  title: '资源分享',
  icon: 'box',
  order: 8,
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

export default defineComponent({
  name: 'ShareIndex',
  setup() {
    const { t } = useI18n();
    const router = useRouter()

    onMounted(() => {
      router.replace('/share/home')
    })

    return () => <div>{t("sharePublic.card.work.loading")}</div>
  }
})