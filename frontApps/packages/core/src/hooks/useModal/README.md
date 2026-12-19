# useModal 说明

> 这份文档只整理当前源码和仓库内的真实调用方式，适合给 AI 读取。  
> 不补充源码和实例里没有出现的“推测性用法”。

## 位置

- 源码入口: [index.tsx](../../../../../../frontApps/packages/core/src/hooks/useModal/index.tsx)
- 样式文件: [style.scss](../../../../../../frontApps/packages/core/src/hooks/useModal/style.scss)
- 公共导出: [lib.ts](../../../../../../frontApps/packages/core/lib.ts)

## 这个 hook 做什么

`useModal` 是对 `@pkg/ui` 里 `Modal.open` 的一层封装。

它的核心作用是：

- 统一使用项目里的全局 modal zIndex
- 把 `loading` 变成可直接调用的 `setLoading()`
- 保留 `Modal.open` 原有的大部分参数能力

## 典型调用点

仓库里的实际调用很多，下面这些比较有代表性：

- [packages/core/src/hooks/useSchemaFormModal/index.tsx](../../../../../../frontApps/packages/core/src/hooks/useSchemaFormModal/index.tsx)
- [packages/core/src/views/account/index.tsx](../../../../../../frontApps/packages/core/src/views/account/index.tsx)
- [apps/admin/src/composables/authFlow.tsx](../../../../../../frontApps/apps/admin/src/composables/authFlow.tsx)

## `useModal(options)`

### 入参类型

源码里定义的是：

```ts
type UseModalOptions = {
  content: any
  loading?: boolean
  actions?: any
  fullScreen?: boolean
  fullScreenTop?: number
} & ModalProps
```

也就是说，除了下面这些额外字段以外，其余参数都直接透传给 `@pkg/ui` 的 `Modal.open`：

- `content`
- `loading`
- `actions`
- `fullScreen`
- `fullScreenTop`

### 返回值

源码里返回的是 `Modal.open(...)` 的实例，并额外挂了一个方法：

- `close?: () => void`
- `destroy?: () => void`
- `update?: (config) => void`
- `setLoading?: (loading: boolean) => void`

## 约定行为

- 如果没有显式传 `zIndex`，会从 `useAppStore().getGlobalModalZIndex()` 取默认值。
- `setLoading(true/false)` 实际上是调用 `update({ confirmLoading })`。
- `content` 可以是 VNode、组件、渲染函数等，是否可用取决于 `@pkg/ui` 的 `Modal.open` 能力。

## 最小示例

```ts
const modal = useModal({
  title: '示例弹窗',
  width: 1000,
  content: <div>content</div>
})

modal?.setLoading?.(true)
modal?.destroy?.()
```

## 真实用法

### 1. 包一层表单弹窗

`useSchemaFormModal` 会先构造内容，再把内容交给 `useModal` 打开，属于最典型的组合方式。

### 2. 包一层选择器弹窗

把一个表格组件塞进 `content`，再通过 `footer: () => null`、`onOk`、`destroy()` 组合出选择器行为。

### 3. 直接打开内容弹层

仓库里也有直接打开表格、JSON 视图、详情视图的写法，都是同一个 `useModal`。

## 适合注意的点

- `useModal` 本身不负责表单校验，也不负责业务提交。
- 如果你要实现“确认按钮 loading”，优先调用 `setLoading()`，不要自己直接拼外层状态。
- 如果要做全屏弹窗，当前源码里已经预留了 `fullScreen` 和 `fullScreenTop` 字段，但具体视觉效果还是取决于 `@pkg/ui` 的 modal 样式实现。
