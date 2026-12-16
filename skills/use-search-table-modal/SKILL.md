---
name: use-search-table-modal
description: 列表查询 + 弹层展示的标准范式（useSearchTable + useModal）。Invoke when 实现列表分页/筛选/弹窗/刷新/清空/关闭 等组合功能。避免手写分页与请求状态机，统一调用 @pkg/core。
---

# use-search-table-modal

## Purpose

在本仓库中实现“列表查询 + 弹层展示”时，统一采用 `useSearchTable + useModal` 的标准范式，避免手写分页/请求状态机和错误的 modal 参数用法。

## When to use

- 需要在弹层内展示可分页、可筛选的表格数据。
- 需要“刷新/清空/关闭”等弹层操作按钮。
- 需要与本项目 `@pkg/core` 风格保持一致。

## Source of truth

- 参考实现：`frontApps/apps/admin/src/views/admin/share/list/index.tsx`（活页面；原 valueCard/grant-record 参考已于 2026-10-27 随死模块删除，见 `.docs/10-27/useSearchTable冗余整治方案.md`）

## Rules (must follow)

1. `useSearchTable` 负责请求、分页、筛选、表格渲染。
2. `useModal` 负责弹层承载，`content` 直接传 `Table`。
3. 操作按钮放 `useModal.actions`。
4. 不在同一弹层里混用“手写请求分页状态”和 `useSearchTable`。
5. 不传自造 modal 字段，按项目已有字段使用。
6. **页面主表格禁止传 `title`（2026-11-18，ESLint 强制）**：左侧菜单已展示页面标题（routeMeta.title），页面级 `useSearchTable` 再传 title 会重复渲染 h2 标题，`views/**` 下 ESLint `no-restricted-syntax` 直接报 error。`title` 仅限同页多表格区分区块场景（先例 `views/admin/shareHealth/`），详见 AGENTS.md §7.8。弹窗内表格可传 title（弹窗没有菜单标题，如 JobDetail「执行日志」）。
7. **`filter.list` 每项 `flex` 最小传 4**（24 栅格制下至少占 1/6 行宽；小于 4 筛选项过窄，label/控件被挤压变形）。例：`{ key: 'keyword', label: '标题', type: 'input', fixed: true, flex: 4 }`。
8. **`fixed` 按位次设置：只有 `list` 中长度超过 4 的部分（第 5 项及以后）才可 `fixed: false`**，前 4 项恒为 `fixed: true`；`list` 不超过 4 项时全部固定。机制：`fixed: true` 的项在收起态常驻可见，`false` 的项折叠进「更多」展开后才出现（filter.tsx `listRef` 只取 fixed 项）；收起态一行即前 4 项 + 搜索按钮，位次规则保证折叠行为一致可预期。

## Canonical pattern

```tsx
import { useModal, useSearchTable } from '@pkg/core'

export const openXxxModal = () => {
  const { Table, refresh } = useSearchTable({
    // 注意：页面主表格不传 title（菜单已有标题）；弹窗内表格才有 title 语义
    requestURL: '/api/xxx',
    // filter.list 传参规则：每项 flex ≥ 4；仅第 5 项起 fixed: false（前 4 项常驻）
    filter: {
      list: [
        { key: 'keyword', label: '标题', type: 'input', fixed: true, flex: 4 },
        { key: 'status', label: '状态', type: 'select', fixed: true, flex: 4, config: { options: [] } },
        { key: 'platform', label: '平台', type: 'select', fixed: true, flex: 4, config: { options: [] } },
        { key: 'source', label: '来源', type: 'select', fixed: true, flex: 4, config: { options: [] } },
        // 第 5 项起才允许 fixed: false（收起态折叠进「更多」）
        { key: 'createdAt', label: '时间', type: 'range-picker', fixed: false, flex: 4 }
      ]
    },
    table: {
      columns: []
    },
    onInterceptRequest: (params) => ({
      page: params.current,
      pageSize: params.size
    })
  })

  let modal: { close?: () => void } | null = null
  modal = useModal({
    width: 900,
    content: Table,
    actions: () => (
      <>
        <button onClick={() => void refresh()}>刷新</button>
        <button onClick={() => modal?.close?.()}>关闭</button>
      </>
    )
  })
}
```

## Checklist

- [ ] 页面主表格 config **不含 `title`**（菜单已展示标题，ESLint 会拦截；仅弹窗内表格/同页多区块可传）
- [ ] `content` 使用 `Table`（不是 `<Table />`）
- [ ] 分页参数通过 `onInterceptRequest` 映射
- [ ] 仅一套操作按钮（`actions`）
- [ ] 清空后调用 `refresh()` 同步数据
- [ ] 控制台无未定义函数或状态残留错误
- [ ] `filter.list` 每项 `flex >= 4`（24 栅格制，最小 4）
- [ ] `fixed: false` 只出现在 `list` 第 5 项及以后（前 4 项恒 true；不足 4 项时全 true）
