# SearchTable / useSearchTable 说明

> 这份文档只整理当前源码和仓库内的真实调用方式，适合给 AI 读取。  
> 不补充源码和实例里没有出现的“推测性用法”。  
> 最近同步：2026-10-27（冗余整治 + 缺陷修复后）

## 位置

- 源码入口: `frontApps/packages/core/src/components/search-table/index.tsx`
- 筛选器实现: `frontApps/packages/core/src/components/search-table/filter.tsx`
- 表格渲染器: `frontApps/packages/core/src/components/search-table/table.tsx`
- 工具函数: `frontApps/packages/core/src/components/search-table/utils.ts`
- 公共导出: `frontApps/packages/core/lib.ts`

## 这个模块提供什么

一套“带筛选、分页、排序、工具栏、动态展示列、多选”的列表页面方案。

对外导出（见 `lib.ts`）：

- `useSearchTable`
- `useSearchTableRefresh`
- `useTabSearchTable`
- `useTableAction`
- `useTableAddress`
- `SearchTableConfig`（类型）

> ⚠️ 2026-10-27 起以下导出**已移除**：`SearchTable`（组件默认导出）、`useSearchTableReload`、`useTableLongText`、`useTableImages`。
> 刷新能力统一走 `useSearchTable` 返回的 `refresh()`；唯一例外是 `useTabSearchTable` 的
> `{ title, config }` 形式（组件内部创建 SearchTable、不返回 refresh），
> 其外部刷新按 tableKey 走 `useSearchTableRefresh`（2026-11-16 重新转发）。

## 典型调用点

仓库里实际在用的地方（可作阅读顺序）：

- `frontApps/apps/admin/src/views/admin/share/list/index.tsx`（columnSettings 动态展示列 + 多选批量操作 + assertBatchLimit 上限）
- `frontApps/apps/admin/src/views/workflow/list/index.tsx`
- `frontApps/apps/admin/src/views/market/gold/index.tsx`（`useTabSearchTable` 四标签：dataSource 本地表 + requestURL 分页表 + 自定义走势面板 VNode 混排）

> 注：原 file-manager 示例（FileSearch/PhotoOrganize/ClipboardHistory）已随该应用移除（2026-10-27）。

## `useSearchTable(config, slots?)`

### 返回值

- `refresh()` — 重新拉取数据（带 loading）
- `Table` — 可直接渲染的表格组件
- `dataRef` — 当前页数据的响应式引用

### 基本用途

作用不是“直接返回数据”，而是返回一个可直接渲染的表格组件 `Table`，同时保留刷新能力。

```tsx
const { Table, refresh } = useSearchTable({
  // 页面主表格禁传 title（菜单已展示页面标题，ESLint 强制，见 AGENTS.md §7.8）
  requestURL: '/api/menu',
  table: {
    columns: []
  }
})

return () => <div>{Table}</div>
```

### `config` 字段（当前源码确认）

#### 基础展示

- `key?: string` — 表格唯一 key（`columnSettings` 持久化依赖它）
- `className?: string` — 作用于外层 `st-wrapper`
- `title?: any` — 区块标题，支持函数形式；**仅供同页多表格区分区块**（如 shareHealth），页面主表格禁传
- `titleBehind?: any` — 标题右侧内容
- `toolbar?: any` — 工具栏内容

#### 数据与请求

- `requestURL?: string` — 列表接口地址（走 `request`，GET）
- `dataSource?: (filterState?) => any[]` — **本地数据源**：提供后跳过请求层，由组件做前端分页；适用于数据只在前端 store 的场景
- `onInterceptRequest?: (params) => params` — 请求参数拦截（分页/排序参数映射）
- `onInterceptResponse?: (response) => response` — 响应数据拦截（只调用一次）

#### 表格本身

- `table?: OmittedTableProps | ComputedValue<OmittedTableProps>` — 透传给表格的配置
- `defaultDescs?: string` — 默认降序字段
- `pageSizeOptions?: (string | number)[]` — 分页尺寸选项（与默认 10/20/50/100 合并去重排序）
- `multiple?: (payload) => void` — 开启多选，勾选时回调
- `multipleValue?: { value: (string | number)[] }` — 多选选中项（响应式）

#### 筛选

- `filter?: ComputedValue<FilterDefine>`

#### 其他

- `columnSettings?: boolean` — 开启「展示列」下拉（需同时传 `key`；勾选持久化 localStorage；`fixed` 列不可隐藏）

> 已于 2026-10-27 移除的字段（勿再用）：`toolbarHidden`、`filterFront`、`filterBehind`、`footer`、`props`、`customTable`、`exportURL`、`builtInActions`、`dataSourceFormat`、`onReset`、`onActivated`、`initialSize`、`rowSelection`、`customRequest`。

### 行为规则

- `requestURL` 与 `dataSource` 都没有时提示「请设置 requestURL」。
- 首次渲染后 `Filter` 自动触发一次搜索。
- 搜索时分页重置到第 1 页。
- 排序转换成 `ascs` / `descs`，字段名经 `snakeCase` 处理。
- 列表更新后表格滚回顶部。
- 页面重新激活时，若已有数据则静默刷新一次（无 loading）。
- 并发请求只采纳最后一次响应（请求序号防护），旧响应不会覆盖新数据。
- 本地数据源模式下，分页越界（数据变少）会自动回退到最后一页。
- `multipleValue` 传入的是 `{ value: id[] }` 结构；「全选」按**本页记录是否全在选中集合内**判定（不按数量比较，避免跨页错位）。

### 响应结构约定

远程请求读取 `res.data`：

- `res.data` 是数组 → 直接作为表格数据
- `res.data` 是对象 → 读取 `records` / `total` / `size` / `current`

本地数据源则由组件自行切分 `records` 与 `total`。

## `filter`

源码在 `filter.tsx`。

### `FilterDefine`

```ts
type FilterDefine = {
  list: FilterItem[]
  autoSearchOnChange?: boolean
  format?: (rawParams) => record
  default?: Record<string, any>
}
```

### `FilterItem` 字段

- `key: string`
- `label: string`
- `type?: 'input' | 'input-number' | 'range-number' | 'select' | 'date-picker' | 'range-picker' | 'time-picker' | 'time-range-picker' | 'cascader' | 'size-condition'`
- `widget?: (props) => any`
- `config?: any`
- `autoSearchOnChange?: boolean`
- `flex?: 1..24`
- `fixed?: boolean`
- `hidden?: boolean`
- `withWrap?: boolean`
- `maxWidth?: number`
- `minWidth?: number`

### 筛选器行为

- 默认只渲染固定项；点击「全量筛选」显示全部。
- `widget` 优先级高于 `type`；`widget` 出现时默认带一层包裹。
- `autoSearchOnChange` 可写在单项上，也可写在整个 `filter` 上。
- `type === 'range-picker'` 时 `getFilterState()` 会拆成 `xxx_ge` / `xxx_le`。
- `defaultState` 初始化时进入筛选器状态。
- 重置会清空筛选状态并自动触发搜索。
- 列头筛选会写透进顶部筛选条（单一数据源），顶部修改/重置后列头图标同步。

## `table`

表格列配置来自 `config.table.columns`。源码确认的特性：

- `hidden: true` 的列会被过滤掉
- `sorter` 可显式传；`createTime` / `updateTime` / `sort` 列默认带排序
- `defaultDescs` 影响默认降序字段
- `customRender` 会被包一层 `try/catch`
- `multiple` 打开时会在首列插入选择列

## `useTabSearchTable(list)`

把多个表格/组件包装成标签页样式。输入可以是：

- `useSearchTable(...).Table` 的数组
- `{ title, config }[]`

行为：只激活当前 tab 内容、缓存已打开过的页、暴露 `current` 与 `toggle`。

## `useTableAction`

用于生成操作列。

```ts
useTableAction({
  align?: 'center' | 'left' | 'right',
  list: Array<TableAction | false | null | undefined>
})
```

`TableAction` 字段：

- `title: string`
- `description?: any` — 有值时以 Tooltip 包裹
- `type?: 'danger'` — 危险操作（红色）
- `disabled?: boolean`
- `hidden?: boolean` — 为 true 直接不渲染
- `icon?: any` — 字符串时走 `Icon name=...`
- `onClick?: () => void` — 未传时点击提示「似乎没有发生什么事情」

> ⚠️ 2026-10-27 移除的字段（勿再用）：`permission`、`perm`、`label`、`pagePath`、`hiddenMode`。原先基于这些字段的权限判断在角色制模型下恒等于「仅管理员可见」，已简化为不判断。

## `useTableAddress`

经纬度地址展示，点击后调用地图查看能力。

## 备注

- 滚动位置恢复依赖表体内滚容器 `.ice-table-body`（antd `scroll.y` 模式生成）。页面级滚动（未启用表体内滚）时不做恢复。
- 列宽自适应由 `utils.ts` 的 `getColumnWidth` 计算，文本测量走 canvas 并带上限缓存。
