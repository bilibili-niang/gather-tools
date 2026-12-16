import { computed, defineComponent, type PropType } from 'vue'
import usePermissionStore from '../../stores/permission'

/**
 * Auth 权限包裹组件（权限体系重建 P1，2026-11-18）
 *
 * 插槽模式的权限显隐：无权限时整段不渲染（section/action 通用，mode 仅作语义标注）。
 *
 * 用法：
 *   <Auth code="user:create"><Button>新建用户</Button></Auth>
 *   <Auth codes={['a', 'b']}>…</Auth>          // 任一命中即渲染
 *   <Auth code="user:stats" mode="section">…</Auth>
 *
 * 与 v-auth 的分工：v-auth 管单个元素（含 .disable 禁用态）；Auth 管区块插槽。
 * 运行时同码判断（mode 不参与计算，仅标注收集类型）。
 */
export const Auth = defineComponent({
  name: 'Auth',
  props: {
    /** 单个权限码 */
    code: { type: String, default: '' },
    /** 权限码数组（与 code 二选一，同时存在以数组为准） */
    codes: { type: Array as PropType<string[]>, default: undefined },
    /** 语义标注：section（展示区域）/ action（按钮），不参与运行时判断 */
    mode: { type: String, default: 'action' }
  },
  setup(props, { slots }) {
    const permissionStore = usePermissionStore()
    const allowed = computed(() => {
      const list = props.codes?.length ? props.codes : props.code ? [props.code] : []
      // 未标码 = 纯容器，不拦（收集侧由插件负责；运行时不引入静默隐藏）
      if (list.length === 0) return true
      return permissionStore.hasPermission(list)
    })
    return () => (allowed.value ? slots.default?.() : null)
  }
})

export default Auth

// 全局注册后（app.component）供 TSX/模板免 import 解析
declare module 'vue' {
  export interface GlobalComponents {
    Auth: typeof Auth
  }
}
