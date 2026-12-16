import { computed, defineComponent, ref, watch, type VNode } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Icon, Menu } from '@pkg/ui'
import { usePermissionStore } from '@pkg/core'
import { useI18n } from 'vue-i18n'
import { menuTree, resolveMenuText, type MenuItem } from '@/router/auto'
import './style.scss'

/** @pkg/ui Menu items 最小契约（只声明本组件用到的字段；icon 为 VNode） */
interface SidebarMenuEntry {
  key: string
  label: string
  icon?: VNode
  children?: SidebarMenuEntry[]
}

/** 菜单节点：router/auto 的 MenuItem + 历史过滤字段 hidden（buildMenuTree 不产出该字段，过滤逻辑保持原样不动）；children 递归同型，保证子级也能读 hidden */
type SidebarMenuNode = MenuItem & { hidden?: boolean; children: SidebarMenuNode[] }

export default defineComponent({
  name: 'SidebarMenu',
  setup() {
    const route = useRoute()
    const r = useRouter()
    const permissionStore = usePermissionStore()
    const { t } = useI18n()

    // 基于前端 routeMeta 自动生成的 menuTree，按权限码/角色过滤（权限体系重建 P1）：
    // 声明了 routeMeta.permission → 按码 hasPermission；未声明 → 按 role（渐进口径，与守卫 §6.4 对齐）；
    // 两者皆无 → 登录即可见（保持存量行为）。
    // 分组（一级菜单）：自身可见，或任一子项可见即显示——被授权的非 admin 用户能从分组进入
    // （子项按码/角色各自过滤；存量无授权用户下子项全灭 → 分组维持原 role 口径隐藏）。
    const displayTree = computed(() => {
      const tree: SidebarMenuNode[] = menuTree
      const visible = (item: { permission?: string; role?: string | string[] }) => {
        if (item.permission) return permissionStore.hasPermission(item.permission)
        if (item.role) return permissionStore.hasRole(item.role)
        return true
      }
      return tree
        .map((group) => ({
          ...group,
          children: group.children.filter(
            // 交叉数组 filter 的参数推断会回退到 MenuItem，显式标注走递归同型
            (child: SidebarMenuNode) => !child.hidden && visible(child)
          )
        }))
        .filter(
          (group) =>
            (visible(group) || group.children.length > 0) &&
            (group.path || group.children.length > 0)
        )
    })

    // 选中与展开状态
    const selectedKeys = computed(() => [route.path])
    const initialOpen = (() => {
      const activeGroup = displayTree.value.find((g) => g.children?.some((c) => c.path === route.path))
      return activeGroup ? [activeGroup.path || activeGroup.title] : []
    })()
    const openKeys = ref<string[]>(initialOpen)
    watch(() => route.path, () => {
      const activeGroup = displayTree.value.find((g) => g.children?.some((c) => c.path === route.path))
      openKeys.value = activeGroup ? [activeGroup.path || activeGroup.title] : []
    })

    // 菜单文案:i18n titleKey 优先(约定式 menu.* key,auto.ts menuKeyOfPath),
    // 一级分组名兼容历史 menu.X.title 子键(resolveMenuText),皆缺失回退中文 title
    // ——t() 读 locale 建立响应依赖,切语言 items computed 自动重算
    const labelOf = (item: { title: string; titleKey?: string }): string =>
      item.titleKey ? resolveMenuText(t, item.titleKey, item.title) : item.title

    // 转换为 Ant Design Vue Menu 的 items(同时过滤 hidden 项)。
    // 对齐契约：icon 只归一级分组，二级项一律纯文字——二级若渲染 icon（哪怕名字无效的
    // 透明占位）会把文本右推 24px，与无 icon 的组错位（2026-09-17 实测踩中）
    const items = computed<SidebarMenuEntry[]>(() =>
      displayTree.value.map((group) => {
        const key = group.path || group.title
        const children = (group.children || [])
          .filter((child: SidebarMenuNode) => !child.hidden)
          .map((child): SidebarMenuEntry => ({
            key: child.path!,
            label: labelOf(child)
          }))
        if (children.length > 0) {
          return {
            key,
            label: labelOf(group),
            icon: group.icon ? <Icon name={group.icon}/> : undefined,
            children
          }
        }
        return {
          key,
          label: labelOf(group),
          icon: group.icon ? <Icon name={group.icon}/> : undefined
        }
      })
    )

    const onSelect = (key: string) => {
      if (typeof key === 'string' && key) {
        r.push(key)
      }
    }

    return () => (
      <div id="main-sidebar" class="main-sidebar">
        <Menu
          items={items.value}
          selectedKeys={selectedKeys.value}
          openKeys={openKeys.value}
          onOpenChange={(keys: string[]) => (openKeys.value = keys)}
          onSelect={onSelect}
        />
      </div>
    )
  }
})
