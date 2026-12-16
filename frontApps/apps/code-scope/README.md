# CodeScope（@pkg/code-scope）

纯本地的 JS/TS 项目静态审查桌面客户端：选目录 → 全量解析 → 图形化引用关系 + 未引用代码清单。

文档体系在宿主仓库 `codeScope/docs/`（开发前必读工程流程 00-工程章程）。

## 结构

```
engine/    分析引擎（纯 TS，零 Electron/UI 依赖；A2 扫描/B1 提取/B2 解析/B3+ 判定）
electron/  Electron 主进程（main/ipc/preload/workers）
src/       Vue 3 渲染层（views P1~P7 / components / stores）
```

## 命令

```bash
pnpm codeScope:dev          # 开发（vite + vite-plugin-electron，弹 Electron 窗口）
pnpm codeScope:typecheck    # vue-tsc
pnpm codeScope:lint         # eslint
pnpm codeScope:test         # vitest（engine 单测）
pnpm codeScope:build        # 三件套 + vite build + electron-builder --dir
```
