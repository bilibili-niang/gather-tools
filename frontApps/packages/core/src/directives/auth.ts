import { watch, type Directive, type DirectiveBinding } from 'vue'
import usePermissionStore from '../stores/permission'

/**
 * v-auth 权限指令（权限体系重建 P1，2026-11-18）
 *
 * 用法：
 *   v-auth="'user:create'"            // 无权限：移除元素（注释占位，权限到位后可恢复）
 *   v-auth="['a', 'b']"               // 数组 = 任一命中即显示
 *   v-auth.disable="'user:create'"    // 无权限：置 disabled 而非移除
 *
 * 设计要点：
 * - 「移除」用注释节点占位而非真删除：权限数据是异步加载的（/permission/current），
 *   首屏可能先渲染后到码——占位可在 setPermissions 后恢复，避免按钮被永久吞掉。
 * - 指令挂载时订阅 store，updated/unmounted 时清理，元素随页面卸载自然回收。
 * - .disable 保留元素原始 disabled 态（首次记录），只在无权限时压 disabled。
 */

interface AuthElState {
  /** 是否处于无权限移除态 */
  removed: boolean
  /** 移除前的下一个兄弟节点（用于恢复定位，即 v-if 的占位策略） */
  placeholder: Comment | null
  /** 元素自身的原始 disabled 态（false = 原本可点） */
  origDisabled: boolean
  /** 是否记录过原始 disabled */
  tracked: boolean
  /** store 订阅清理函数 */
  stop: (() => void) | null
}

const stateMap = new WeakMap<HTMLElement, AuthElState>()

const getState = (el: HTMLElement): AuthElState => {
  let s = stateMap.get(el)
  if (!s) {
    s = { removed: false, placeholder: null, origDisabled: false, tracked: false, stop: null }
    stateMap.set(el, s)
  }
  return s
}

const readValue = (binding: DirectiveBinding<string | string[]>): string[] => {
  const v = binding.value
  if (!v) return []
  return Array.isArray(v) ? v.filter(Boolean) : [v]
}

/** 无权限且非 disable 修饰 → 移除（注释占位）；恢复时插回原位 */
const removeEl = (el: HTMLElement, s: AuthElState) => {
  if (s.removed || !el.parentNode) return
  const placeholder = document.createComment('v-auth')
  const next = el.nextSibling
  el.parentNode.insertBefore(placeholder, el)
  el.parentNode.removeChild(el)
  s.placeholder = placeholder
  s.removed = true
}

const restoreEl = (el: HTMLElement, s: AuthElState) => {
  if (!s.removed) return
  const ph = s.placeholder
  if (ph && ph.parentNode) {
    ph.parentNode.insertBefore(el, ph)
    ph.parentNode.removeChild(ph)
  }
  s.placeholder = null
  s.removed = false
}

const applyDisable = (el: HTMLElement, s: AuthElState, allowed: boolean) => {
  if (!s.tracked) {
    s.origDisabled = (el as HTMLButtonElement).disabled === true || el.hasAttribute('disabled')
    s.tracked = true
  }
  if (allowed) {
    // 恢复原始状态（原本就禁用的保持禁用，不越权替业务开闸）
    if (!s.origDisabled) el.removeAttribute('disabled')
    el.removeAttribute('aria-disabled')
    el.classList.remove('ice-auth-disabled')
  } else {
    el.setAttribute('disabled', '')
    el.setAttribute('aria-disabled', 'true')
    el.classList.add('ice-auth-disabled')
  }
}

const apply = (el: HTMLElement, binding: DirectiveBinding<string | string[]>) => {
  const store = usePermissionStore()
  const codes = readValue(binding)
  const allowed = codes.length === 0 ? true : store.hasPermission(codes)
  const s = getState(el)

  if (binding.modifiers.disable) {
    // disable 模式永不移除元素，只压状态
    applyDisable(el, s, allowed)
    return
  }
  if (allowed) restoreEl(el, s)
  else removeEl(el, s)
}

/**
 * v-auth 指令实现
 */
export const authDirective: Directive = {
  mounted(el: HTMLElement, binding) {
    const s = getState(el)
    apply(el, binding)
    // 订阅权限数据变化：异步 setPermissions 到达后重算（移除态可恢复/未授权态可补禁）
    s.stop = watch(
      () => {
        const store = usePermissionStore()
        return [
          store.isLoaded,
          store.isSuperAdmin,
          store.permissions.join(','),
          JSON.stringify(binding.value)
        ] as const
      },
      () => {
        if (el.isConnected || s.removed) apply(el, binding)
      }
    )
  },
  updated(el: HTMLElement, binding) {
    // binding 变化（含 v-if 场景重挂载外的更新）时重算
    apply(el, binding)
  },
  unmounted(el: HTMLElement) {
    const s = stateMap.get(el)
    if (s?.stop) s.stop()
    stateMap.delete(el)
  }
}

export default authDirective
