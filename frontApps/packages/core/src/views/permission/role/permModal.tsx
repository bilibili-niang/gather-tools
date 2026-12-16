import { defineComponent, ref, computed, type VNode } from 'vue'
import { Tabs, TabPane, Tree, Tag, Button } from '@pkg/ui'
import useModal from '../../../hooks/useModal'
import { coreT } from '../../../locale'
import {
  getPermissionTree,
  getRolePermissionIds,
  putRolePermissions,
  type PermissionModuleNode,
  type PermissionLeaf
} from '../../../api/permission'
import './permModal.scss'

/** type → i18n key（§2.2 四级粒度；渲染时 coreT，语言切换安全） */
const TYPE_KEY: Record<number, string> = {
  1: 'perm.type.page',
  2: 'perm.type.sectionLong',
  3: 'perm.type.button',
  4: 'perm.type.api'
}

/** 弹窗操作的目标角色（列表行） */
export interface RoleRow {
  id: string
  name?: string
  displayName?: string
}

interface TreeNode {
  key: string
  title: VNode | string
  children?: TreeNode[]
  isLeaf?: boolean
}

/** 叶子标题：名称 + 码 + （api 型）remark + 接口拦截标注（§7.1 树节点展示） */
const renderLeafTitle = (leaf: PermissionLeaf): VNode => (
  <div class="perm-leaf">
    <span class="perm-leaf-name">{leaf.name}</span>
    <code class="perm-leaf-code">{leaf.code}</code>
    {leaf.type === 4 && leaf.remark ? <span class="perm-leaf-remark">{leaf.remark}</span> : null}
    {leaf.apiBound ? <Tag color="processing">{coreT('perm.role.apiBound')}</Tag> : null}
  </div>
)

/** 按 tab 过滤 type 分组并产出树节点 + 叶子 id 集合 */
const buildTree = (mods: PermissionModuleNode[], includeTypes: number[]) => {
  const nodes: TreeNode[] = []
  const leafIds = new Set<string>()
  for (const m of mods) {
    const groups = m.children.filter(g => includeTypes.includes(g.type))
    if (groups.length === 0) continue
    const children: TreeNode[] = []
    for (const g of groups) {
      const leaves: TreeNode[] = g.children.map(l => {
        leafIds.add(l.id)
        return { key: l.id, title: renderLeafTitle(l), isLeaf: true }
      })
      children.push({
        key: `t:${m.module}:${g.type}`,
        title: coreT('perm.role.groupCount', {
          label: TYPE_KEY[g.type] ? coreT(TYPE_KEY[g.type]) : coreT('perm.type.group'),
          n: leaves.length
        }),
        children: leaves
      })
    }
    nodes.push({
      key: `m:${m.module}`,
      title: `${m.name} · ${m.module}`,
      children
    })
  }
  return { nodes, leafIds }
}

/**
 * 角色权限分配弹窗（P2-1，需求 §7.1）
 *
 * - 双 tab：功能权限（page/section/action）/ 接口权限（api），800px，标题带角色名
 * - 加载 Promise.all 双请求，任一失败不打开（防空回显；失败 toast 由 api 层 reqToast 负责）
 * - 受控思路：checked 存「叶子 permissionId」全集；module/type 父级勾选态由 Tree 级联派生，
 *   提交时过滤掉合成父级 key（只存叶子）
 * - 停用点授权保留：initialIds 中不在树上的 id（停用=树中隐藏）原样随保存提交（§4.1 存量授权保留）
 * - 无变动不发请求；保存中 setLoading 防重；重开=全新调用（状态天然重置）
 */
export const openRolePermissionModal = (record: RoleRow, onSaved?: () => void) => {
  // 1) 双请求（任一失败：toast 已出，不开弹窗）
  Promise.all([getRolePermissionIds(record.id), getPermissionTree()]).then(([idsRes, treeRes]) => {
    if (!idsRes?.isSuccess?.() || !treeRes?.isSuccess?.()) return

    const initialIds: string[] = idsRes.getData()?.permissionIds || []
    const tree: PermissionModuleNode[] = treeRes.getData() || []

    const func = buildTree(tree, [1, 2, 3])
    const api = buildTree(tree, [4])
    const allLeafIds = new Set([...func.leafIds, ...api.leafIds])
    // 树上不可见的存量授权（停用点）——保存时原样保留
    const hiddenIds = initialIds.filter(id => !allLeafIds.has(id))
    const initialSet = new Set(initialIds)

    const checked = ref<Set<string>>(new Set(initialIds.filter(id => allLeafIds.has(id))))
    const tabKey = ref('func')
    const saving = ref(false)

    const checkedFuncKeys = computed(() => [...checked.value].filter(id => func.leafIds.has(id)))
    const checkedApiKeys = computed(() => [...checked.value].filter(id => api.leafIds.has(id)))

    const isDirty = computed(() => {
      const next = [...checked.value, ...hiddenIds]
      return next.length !== initialIds.length || next.some(id => !initialSet.has(id))
    })

    // 受控树（§7.1）：checkedKeys 单源（checked Set）；onUpdate:checkedKeys 回写本 tab 叶子集。
    // （实测 antd-vue 4.2.6 的 defaultCheckedKeys 非受控初始化在该弹窗场景不回显，受控模式确定性修复）
    const makeOnCheck = (universe: Set<string>) => (keys: unknown) => {
      const list: string[] = Array.isArray(keys) ? (keys as string[]) : []
      const kept = [...checked.value].filter(id => !universe.has(id))
      for (const k of list) {
        if (universe.has(k)) kept.push(k)
      }
      checked.value = new Set(kept)
    }

    let modal: { close?: () => void; destroy?: () => void } | null = null
    // 保存（§17.10 actions 渲染函数范式：Modal.open 的 footer 只认 footer/actions，
    // okText/onOk 不会生成按钮——首版踩坑实测）
    const doSave = async () => {
      if (saving.value) return
      if (!isDirty.value) {
        modal?.destroy?.()
        return
      }
      saving.value = true
      try {
        // hiddenIds（停用点存量授权）随保存原样提交
        const res = await putRolePermissions(record.id, [...checked.value, ...hiddenIds])
        if (res?.isSuccess?.()) {
          onSaved?.()
          modal?.destroy?.()
        }
        // 失败：api 层 reqToast 已提示；保持弹窗（勾选不丢）
      } finally {
        saving.value = false
      }
    }
    modal = useModal({
      title: coreT('perm.role.assignTitle', { name: record.displayName || record.name || '' }),
      width: 800,
      rootClassName: 'ice-perm-modal',
      content: () => (
        <div class="ice-perm-modal-body">
          <Tabs
            activeKey={tabKey.value}
            onUpdate:activeKey={(k: string) => (tabKey.value = k)}
          >
            <TabPane key="func" tab={coreT('perm.role.funcTab', { n: func.leafIds.size })}>
              <Tree
                class="ice-perm-tree"
                checkable
                blockNode
                defaultExpandAll
                treeData={func.nodes as any}
                checkedKeys={checkedFuncKeys.value}
                onUpdate:checkedKeys={makeOnCheck(func.leafIds) as any}
              />
            </TabPane>
            <TabPane key="api" tab={coreT('perm.role.apiTab', { n: api.leafIds.size })}>
              <Tree
                class="ice-perm-tree"
                checkable
                blockNode
                defaultExpandAll
                treeData={api.nodes as any}
                checkedKeys={checkedApiKeys.value}
                onUpdate:checkedKeys={makeOnCheck(api.leafIds) as any}
              />
            </TabPane>
          </Tabs>
          <p class="ice-perm-modal-tip">
            {coreT('perm.role.tip')}
          </p>
        </div>
      ),
      actions: () => (
        <>
          <Button type="primary" loading={saving.value} onClick={doSave}>
            {coreT('perm.action.save')}
          </Button>
          <Button onClick={() => modal?.destroy?.()}>{coreT('core.confirm.cancel')}</Button>
        </>
      )
    })
  }).catch(() => {
    // 请求层异常：api 层已 toast；不开弹窗（防空回显）
  })
}

export default openRolePermissionModal
