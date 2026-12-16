import { defineComponent } from 'vue'
import { RouterView } from 'vue-router'

export const routeMeta = {
  title: '权限管理',
  description: '管理系统用户、角色、权限分配，精细化控制不同用户的访问权限。',
  keywords: ['权限管理', '用户管理', '角色管理', 'RBAC'],
  requiresAuth: true,
  order: 800,
  icon: 'data-user',
  role: 'admin',
  // 父级直达自动跳首个子页（与 decoration 同机制；缺它父路径内容区空白）
  redirect: ''
}

export default defineComponent({
  name: 'PermissionIndexPage',
  setup() {
    return () => <RouterView />
  }
})
