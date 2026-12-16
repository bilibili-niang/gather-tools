---
name: use-crud-form
description: Vue 3 列表页 CRUD 表单规范（分级收敛版）。涉及新增、编辑、删除、SchemaForm、useCrud、useSearchTable toolbar 或表格操作列时使用：简单标准 CRUD 走 useCrud，复杂业务表单走 useModal 三环节，删除统一 commonDelete，批量/危险确认统一 useConfirmAction。
---

# use-crud-form（CRUD 表单与操作，分级收敛版）

> 2026-10-27 修订：原版要求"标准新增/编辑必须 useCrud"，但 admin 存量页面全部是复杂业务表单，
> 机械迁移风险大于收益。本版按复杂度分级，规范与现实对齐（见
> [.docs/10-27/Admin列表页增删改封装收敛审查.md](../../.docs/10-27/Admin列表页增删改封装收敛审查.md)）。

## 何时使用

- 列表页需要新增、编辑、删除或查看记录。
- 页面使用 `useSearchTable`，需要表单弹窗、操作列或危险操作确认。
- 用户提到 `useCrud`、`SchemaForm`、`toolbar`、`useTableAction`、`commonDelete` 或 CRUD 表单。

## 强制阅读

- `AGENTS.md` §7.1-§7.7
- `frontApps/packages/core/src/hooks/useCrud.tsx`
- `frontApps/packages/utils/src/dataProcessing.tsx`（commonDelete）
- `frontApps/apps/admin/src/composables/useConfirmAction.tsx`（useConfirmAction + assertBatchLimit）
- `frontApps/packages/core/src/components/search-table/index.tsx`（TableAction 契约 :1032-1041）

## 分级规则（按表单复杂度选型，Must Follow）

### ① 简单标准 CRUD（字段平铺、无条件显隐/动态字段）→ `useCrud`

- 必须用 `useCrud`，不得手写 `Modal + Form + ref` 替代。
- `useCrud` 必须在 `useSearchTable` 之前声明；新增按钮放 `useSearchTable.toolbar`。
- 字段集中在 `useCrud.schema`，后端必填字段设 `required: true`。
- 成功刷新走 `onCreateSuccess` / `onUpdateSuccess` / `onRemove` 成功回调。
- 项目内范例：`packages/core/src/views/permission/account/index.tsx`、`packages/core/src/components/category/index.tsx`。

### ② 复杂业务表单（动态字段、条件显隐、编辑器流程）→ `useModal` 三环节

存量先例：cron JobForm（动态字段）、ItemEditModal（条件字段）、TemplateEditor、workflow/edit（画布）。
表单本身可手写，但三个环节必须统一，不得自造：

| 环节 | 统一做法 | 禁止 |
|------|---------|------|
| 弹窗载体 | `useModal`（命令式） | 手写 `showXxx ref + v-if` 新模式（存量备案可保留） |
| 提交提示 | api 层或调用点 `.reqToast({ successMsg, errorMsg })` | 手写 `message.success/error`、静默失败、`successMsg: ''`（AGENTS §7.7） |
| 成功刷新 | 关闭弹窗后调用列表 `refresh()` | 只关弹窗不刷新 |

### ③ 删除 → `commonDelete`（一律禁止手写 Modal.confirm）

```tsx
commonDelete(
  {
    name: record.title,
    id: record.id,
    tip: '删除条目',            // 确认标题「是否确认${tip}」
    successMsg: '已删除',       // 传 '' 表示静默（api 层已 reqToast 时防双弹）
    okText: '删除',
    customContent: (r) => (<>确定删除「{r.name}」吗？……</>)  // 保留业务警示语
  },
  deleteApi,                    // 接收 record.id；reqResolve 与原始 envelope 响应均兼容
  refresh                       // 无论成败都会执行
)
```

- `commonDelete` 自带高危防线（禁蒙层误关 + 焦点落「取消」+ 红色确认按钮），不要复刻。
- api 层已挂 `reqToast` 的接口（如 cron、search-provider 域）必须传 `successMsg: ''`。

### ④ 批量/非删除危险确认 → `useConfirmAction` + `assertBatchLimit`

- 危险操作确认（上架/下架/硬删/复检执行等）统一 `useConfirmAction({ title, content, confirmText, danger, onConfirm })`。
- 批量上限守卫统一 `if (!assertBatchLimit(ids, 500, '删除')) return`，禁止手写 `message.warning` 上限校验。
- `onConfirm` 失败提示交给 api 层 reqToast，封装只吞错不打扰。
- 范例：`apps/admin/src/views/admin/share/list/useBatchActions.tsx`。

### ⑤ 操作列 → `useTableAction`

字段契约**只有**：`title` / `type?: 'danger'` / `icon` / `disabled` / `hidden` / `description` / `onClick`。
传 `label` / `key` / `danger: true` 会静默失效（无文字、无红色）——2026-10-27 blog 管理页真实踩坑。

## Checklist

- [ ] 表单选型符合分级：简单→useCrud，复杂→useModal 三环节
- [ ] 删除走 `commonDelete`，无手写 `Modal.confirm`
- [ ] 批量上限用 `assertBatchLimit`，危险确认用 `useConfirmAction`
- [ ] 服务端操作提示走 `reqToast`（api 层或调用点），失败必有提示
- [ ] 操作列字段是 `title`/`type`，不是 `label`/`danger`
- [ ] 列表请求使用 `requestURL`，响应遵循 `{ success, data: { records, total, current, size } }`
- [ ] 增删改成功后刷新列表

## 常见错误

| 错误 | 修复 |
|---|---|
| 删除手写 `Modal.confirm` | 调 `commonDelete(record, deleteApi, refresh)` |
| 批量上限手写 `message.warning` | `assertBatchLimit(ids, max, verb)` |
| 危险确认手写弹窗 | `useConfirmAction` |
| 操作列传 `label`/`danger:true` | 改 `title` / `type: 'danger'` |
| `await api()` 裸调无提示（reqResolve 失败会 reject） | 链 `.reqToast({...})` 或确认 api 层已挂 reqToast |
| 复杂表单硬迁 useCrud | 按分级保留手写表单，只统一三环节 |
| 响应判 `res?.success`（ResponseChain 无此字段，恒 undefined） | 用 `res?.isSuccess()`（有 data 时）或 reqToast 返回值判空 |
