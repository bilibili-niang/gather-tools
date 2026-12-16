# Changelog

本文件记录 CodeScope 的显著变更。格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。

## [Unreleased]

### Added
- E2 明暗模式全链落地（此前设置里的主题下拉只存不生效）：`html[theme]` 属性驱动宿主变量体系（settings.theme 单一数据源，不落 localStorage）；system 模式跟随 `prefers-color-scheme` 即时切换；G6 画布双套色集（graphColors 注册表，图例与图色同源）监听 `theme-change` 重建；shiki 代码块固定 github-dark 主题（明暗两主题下深底代码块均可读，避免双主题翻倍 chunk）

### Changed
- **渲染层全部改写为 TSX**（10 个 .vue → defineComponent + JSX，样式迁独立 .scss）：v-model 改受控 value/onChange、emits 改 onXxx 回调 props、公共类 ws-btn/ws-seg 收口 `src/styles/shared.scss`；tsconfig 补 `jsxImportSource: vue`
- 顺带清除违规：DependencyGraph 图例行内 style 改 CSS 变量下发（`--swatch-color`）、ExportDialog 硬编码色改 `--ice-color-danger/success` 变量、ExportDialog/SymbolGraph 重复的按钮样式收口

### Fixed
- SymbolGraph 首屏不渲染（原 .vue 版缺挂载期 rerender 调用，补 onMounted）

### Added（v0.2.0 后首批）
- F10 性能分级 UI 全链接线：startScan 透传 perfMode 覆写（此前主进程存储的 override 从不生效）、工具栏模式下拉（自动/L0/L1/L2，L2 二次确认）、非 L0 模式提示条（降级禁静默铁律）、状态栏展示实际生效档与被跳过能力、L2 下禁用图视图入口
- F1 启动静默自动检查（仅打包版 + 设置开关开启，dev 零出网；有新版经 `update:available` 推送状态栏提示）与「跳过此版本」按钮
- E5 隐私页签网络自检结果行 + 重新自检按钮

### Fixed（v0.2.0 后首批）
- F1 设置开关字段分歧：UI 写 `settings.autoCheckUpdate` 而主进程读 `settings.update.autoCheck`，开关此前永不生效
- F1 手动「检查更新」误走每周节流（手动检查现在免节流）
- 存量 typecheck 错误：`viewState.activeView` 直接解包丢失响应式（改 `storeToRefs`）、`ScanStats.issues` 缺 clonePair/unusedDep/missingDep 三键、`env.d.ts` 的 `mode` 类型对齐引擎 `0|1|2`

## [0.2.0] - 2026-09-13

M2/M3 主体交付（六类检测 + 治理 + 项目管理 + 设置中心 + 引导 + 隐私）。

### Added（引擎）
- B4 循环依赖：迭代化 Tarjan SCC + 环枚举（100/分量上限）+ 破环点建议
- B5 重复代码：滑窗指纹分桶（minLines 8、相似度 0.85、5000 截断；L1 模式阈值 16）
- B6 依赖健康：@types 配对 + 魔法引用豁免 + peer/workspace 豁免
- F10 引擎分级：L0/L1/L2 能力矩阵（L2 禁图/环/克隆），stats 透出 mode/skippedByMode
- A3 增量缓存：内容 hash 命中免重解析；F7 索引版本迁移信息；F8 基准快照断言

### Added（客户端）
- C2 符号级引用图（graph:symbols / graph:neighborhood，面包屑下钻）与 D5 报告导出（markdown/json/csv 六类）
- D4 治理操作（白名单/误报/确认四态）；E3 项目管理（固定/失效/移除）；E4 设置中心五页签；F2 首启引导 + 示例项目；F9 图例面板；F3 日志系统（级别调整/最近日志/诊断包导出）
- D3 代码查看器 shiki 语法高亮；C1 图聚合降级；D2 虚拟滚动；左栏问题直跳与依赖图联动

### Changed
- 移除原生菜单栏；项目切换接系统目录选择对话框

### Fixed
- 进度计数器跨阶段累加（current 超总数）

## [0.1.0] - 2026-09-13

首个 MVP 封版（总纲 M1 范围：A2/B1/B2/B3/C1/C4/D1~D3/E1/F4~F6 全部落地）。

### Added（引擎）
- 五阶段分析管线 `analyze(root, options)`：入口发现 → 文件扫描（gitignore/picomatch 排除）→ 符号提取（ts-morph）→ 引用解析（tsconfig paths 别名，含 references 展开）→ 结论分析（未引用文件/未引用导出）→ 索引写盘（原子写 tmp+rename）
- CLI 入口 `pnpm codeScope:cli`
- 引擎单测 46 例（scan/extract/resolve/detect/version）+ F4 渗透自测 7 例，合计 53 例全绿
- 基准实测：koa（4 文件 0 误报）、typescript-src（89 文件 1.1s）、admin 宿主（166 文件/648 符号/475 边，130 未引用文件/195 未引用导出，与 CLI 一致）

### Added（客户端，Electron 31 + Vue 3.5 + Pinia）
- 三进程模型（F6）：worker_threads 隔离解析（GUI 永不陪葬）、崩溃退避 1s/2s + 同任务 3 次熔断、engine:health 事件、单实例锁
- 安全基线（F4）：contextIsolation + sandbox + 禁 Node、IPC 白名单 + zod 入参校验 + realpath 越界断言、will-navigate/setWindowOpenHandler 拦截、生产禁 devTools
- 配置层（F5）：settings/projects/project-state 三层 schema + 原子写 + 损坏自愈（.bak）
- 三栏工作台（E1）：顶部工具栏（项目下拉/扫描/视图切换/状态栏），左栏统计，中部依赖图/清单双视图，右栏详情
- 依赖图（C1/C4）：G6 v5 力导向画布 + 未引用着色（不可达红/动态疑似橙/正常灰）+ 工具条（缩放/适配）+ 图例
- 问题清单（D1/D2）：类型卡片双色计数总览 + 档位/关键词筛选与分页明细表
- 代码详情（D3 MVP）：右栏文件内容 pre + 行号 + 定义行高亮 + 引用位置列表
- 查询通道：issues:summary / issues:query / graph:query / file:read / refs:query（消费 AnalyzeManager 内存态）
- E2E 钩子：`CODESCOPE_E2E_PROJECT` 环境变量自动打开项目并扫描

### Security
- `system:openExternal` 仅允许 https；`system:openPath` 白名单 userData 前缀；`file:read` resolve+realpath 双层项目边界断言
- CSP `script-src` 含 `unsafe-eval`（antd cssinjs 需要，阶段 5 复核收紧项）

### Known Issues
- renderer 截图自动化在 GPU 合成窗口下不可用（PrintWindow 截空白帧），视觉验收依赖 E2E 数据断言 + 手动走查
- CSP `script-src` 的 `unsafe-eval` 为 antd cssinjs 运行时必需，不可移除
- F10 的 L1 目录集（l1Dirs）引擎侧未实现，UI 暂不提供编辑入口
