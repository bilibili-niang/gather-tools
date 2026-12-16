# ADR-006 · CodeScope 集成于 frontApps monorepo（放弃独立仓库）

> 编号：ADR-006
> 日期：2026-09-12
> 状态：接受（用户拍板，2026-09-12 口头决策）
> 关联：00-工程章程 §1/§3（本文发布时同步修订其「独立仓库」表述）

## 背景

工程文档 v1 规划为独立新仓库 `codeScope`（docs 暂居 frontAndBehind/codeScope，建仓时迁出），阶段 0 按此执行了 pnpm monorepo + Electron 空壳 + ICE UI 副本迁入（packages/ui、config、ant-design-vue fork 共 3107 文件）。用户在阶段 0 中止并拍板：**CodeScope 应作为 `frontApps/apps` 下的新应用开发，复用既有组件资产**。

已建的独立仓库目录已清理（未产生 git 提交，无历史包袱）。

## 备选方案对比

| 方案 | 优点 | 缺点 |
|------|------|------|
| A. 独立仓库（原规划） | 发布/版本独立；产物边界干净；不受宿主 Node 18 约束 | ICE UI 需整副本迁入（含 antd fork 3000 文件）且双向失同步；CI/工具链重复搭建；与"复用组件资产"诉求相悖 |
| **B. frontApps/apps 子应用（采纳）** | `@pkg/ui`/`@pkg/config`/`@pkg/utils` workspace 直接引用零拷贝；CI（lint/typecheck/build）复用宿主流水线；dogfood（以宿主 admin 前端为分析对象）在同一工作区内最顺手；AI 多会话协作/公告板机制直接沿用 | 版本与发布绑定宿主仓库节奏（tag 需加 scope 前缀）；受宿主 Node 18 约束；app 目录归属感弱于独立仓库 |

## 决策

采纳方案 B：CodeScope 落地为 `frontApps/apps/code-scope`（包名 `@pkg/code-scope`），引擎目录 `engine/` 与壳（`electron/`、`src/`）同仓分层。分发模式同时拍板为**免费自用、架构预留开源**（影响 F1 更新两级策略，见 F1 需求说明书 §1）。

## 后果

- 工程章程 §1（基本盘）/§3（结构）/§4（命令）同步修订；阶段 0 重新定义为「frontApps 内新建 app 骨架」。
- 版本与封版 tag 使用 `code-scope-v<x.y.z>` 前缀，避免与宿主 tag 冲突（02-分支与发布管理已同步）。
- 宿主 Node 18 约束沿用；Electron 30 自带运行时不受影响，工程链（vite6/vitest/electron-builder）均兼容 Node 18。
- ICE UI 保持 `workspace:*` 引用，不迁不拷——组件能力随宿主演进而自动受益；反向 CodeScope 专用组件沉淀回 `@pkg/ui` 依 component-extract 惯例（2+ 项目使用才升级）。

## 回滚方案

若未来需要独立发布（开源/商业），以本 ADR 为基线重新立项独立仓库：engine/ 与 src/ 目录边界已按独立包形态设计，迁移成本 = 目录搬移 + workspace 依赖替换为版本引用，预估 ≤ 2 天。
