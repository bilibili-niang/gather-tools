---
name: share-resource-actions
description: 分享资源管理员操作按钮组（ShareResourceActions）的接入与扩展规范。Invoke when 用户说"资源操作"/"管理员操作"/"加管理按钮"/"检测链接"/"下架上架"/"TMDB刮削"/"ShareResourceActions"，或需要在任何展示单个分享资源的页面接入管理操作、扩展新的资源异步任务时。
---

# share-resource-actions（分享资源管理员操作组）

## 何时使用

- 在任何展示**单个分享资源**的页面/弹窗接入管理员操作（C 端详情页、后台列表操作列、详情弹窗等）
- 给资源新增一类管理操作（尤其是「HTTP 秒回 jobId → WS 推进度 → 安全超时」的异步任务）
- 需要按资源状态（在线/下架）切换操作按钮的场景

## When NOT to use

- 批量操作工具栏（多选批量是另一套交互，参考 `views/admin/share/list` 的 toolbar）
- 非分享域的资源操作（组件内聚了 share API，跨域复用需先抽象 props 注入 API）

## 强制阅读

- `AGENTS.md` §7.2（组件分级）、§7.3（样式约束）、§17.2（异步批量任务 + WS 进度模式）
- `vue-component-dev`：TSX 组件写法
- `style-writing` / `css-variable-reference`：改组件样式前必读

## 组件位置

| 文件 | 职责 |
|------|------|
| `frontApps/apps/admin/src/components/ShareResourceActions/index.tsx` | 按钮组组件 |
| `frontApps/apps/admin/src/components/ShareResourceActions/index.scss` | 样式（`--ice-color-*` 体系） |
| `frontApps/apps/admin/src/composables/useShareAsyncJob.ts` | 通用异步任务 runner（三个 WS 任务共用） |

> 组件放 `apps/admin/src/components/`（应用级共享）而非 `@pkg/core`：它内聚了
> `@/api/share` 管理端接口与 `services/realtimeClient`，跨包反向依赖是禁止的。

## 接入三步

```tsx
// 1. 导入
import ShareResourceActions from "@/components/ShareResourceActions";
import { usePermissionStore } from "@pkg/core";

// 2. 宿主按角色条件渲染（避免空 wrapper 撑出多余 margin）
const permissionStore = usePermissionStore();
const refreshDetail = async () => { /* 宿主刷新逻辑，见下文刷新语义 */ };

// 3. 渲染（放在资源主操作区附近）
{permissionStore.isAdmin && (
  <div class="xxx__admin-bar">
    <ShareResourceActions record={share} onChanged={refreshDetail} />
  </div>
)}
```

宿主只负责 wrapper 的布局间距（如 `.share-detail__admin-bar` 的 margin），组件自身不带外边距。

## 行为约定（组件内建，宿主无需关心）

1. **权限**：非 admin 渲染 `null`；接口侧 `roleMust('admin')` 兜底，前端隐藏只是体验层。
2. **状态感知**：`status ?? SHARE_STATUS.ONLINE`（C 端接口只回线上资源，status 缺省即在线）。
   - 在线 → `检测链接 / 下架(二次确认) / TMDB 刮削 / 手动匹配`
   - 下架 → `上架 / 恢复 / 删除`（下架/上架走 `adminBatchShareStatus`，恢复/删除走 `adminRestoreShare/adminRemoveShare`，与后台列表操作列语义一致）
   - 提码找回已于 2026-10-02 整体下线（前后端+WS+筛选派生全删；C 端无码文案统一"暂无提取码，打开链接后以网盘页面提示为准"）
3. **确认弹窗统一走 `@pkg/ui` 的 `Modal.confirm`**（与 `commonDelete`/`useCrud` 同款，应用层直接静态导入即可；
   `@pkg/utils` 内因防循环依赖才用动态 import）。会覆盖数据或影响 C 端可见性的操作必须二次确认：
   - 下架：说明"资源将从资源广场隐藏，可随时上架重新发布"
   - TMDB 刮削：说明会覆盖现有影片元数据
   - 上架/恢复/检测链接为低风险动作，直接执行不打断
5. **异步任务内建**：WS 进度 toast（固定 key 复用）、防并发重入、安全超时转后台、组件卸载自动退订。
6. **`onChanged`**：任一操作成功后调用，宿主负责刷新数据。

### 刷新语义（重要）

管理员操作后资源可能变为**离线态**（如下架），C 端接口会 404。宿主刷新应优先走管理端接口：

```tsx
const refreshDetail = async () => {
  if (permissionStore.isAdmin) {
    const res = await adminGetShareDetail(shareId); // 离线/已删也能拿到
    if (res?.isSuccess() && res.getData()) { store.detail = res.getData(); return; }
  }
  await loadDetail(); // 回退 C 端接口，404 即下架/删除
};
```

## 扩展新操作

### 新增普通操作（同步接口）

在 `ShareResourceActions/index.tsx` 的按钮组内加按钮 + handler，成功后 `message.success` + `emitChanged()`。状态可见性用 `isOnline/isOffline` computed 控制。

### 新增异步任务（WS 进度型）

用 `useShareAsyncJob`，不要手写订阅流程：

```ts
const myJob = useShareAsyncJob<ProgressSummary, FinishedSummary>({
  msgKey: "share-resource-actions:my-job",   // toast 固定 key
  emptyMessage: "没有可处理的条目",
  runningLabel: "XX处理中",
  start: () => myApi([props.record.id]),      // 返回 { jobId, total }
  topicPrefix: "share:my-job",                // topic: {prefix}:{jobId}:progress|finished
  estimateMsPerItem: 15_000,                  // 安全超时 = total * estimate + buffer
  bufferMs: 30_000,
  formatProgress: (s, c, t) => `XX处理中 ${c}/${t}…`,
  formatDone: (s, t) => `完成：…，共 ${t} 条`,
  onFinished: emitChanged,
});
// 按钮 disabled={myJob.active.value}，onClick={() => myJob.run()}
```

两套既有参数（照抄即可）：链接检测 `share:link-check` 15s+30s；TMDB `share:tmdb-enrich` 20s+60s。

## 样式约定

- 只用 `--ice-color-*` / `--ice-spacing-*` / `--radius-*` / `--text-*` 变量，透明度用
  `color-mix(in srgb, var(--xxx) N%, transparent)`，禁止硬编码
- 类名 BEM 全称（`.share-resource-actions__label`），禁止 `&__xxx` 缩写
- 视觉基调：虚线主色描边 + 主色 6% 底，弱化存在感，不抢 C 端主操作

## 真实范例

- ✅ 接入范例：`frontApps/apps/admin/src/views/share/detail/index.tsx`（`share-detail__admin-bar`）
- ✅ 组件本体：`frontApps/apps/admin/src/components/ShareResourceActions/index.tsx`
- ✅ 任务 runner：`frontApps/apps/admin/src/composables/useShareAsyncJob.ts`
- ⏳ 待接入：后台列表操作列 `views/admin/share/list/index.tsx`（与批量工具栏状态联动较深，
  重构前先评估，勿直接替换）
