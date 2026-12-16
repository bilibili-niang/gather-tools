# Open It

> 任何文件的 3 秒查看器——双击即开、大文件不卡、看得舒服、绝不动你的文件。

Tauri 2（Rust 核心）+ Vue 3 壳。产品铁律：**只读 / 秒开 / 永不弹「无法打开」**。
设计与决策文档见主仓 `.docs/10-23/`，实施记录见 `.docs/10-24/`。

> ⚠️ **独立安装**：本目录有独立 `pnpm-workspace.yaml` 与 `pnpm-lock.yaml`（与主仓不共享依赖图），
> 首次开发/跑测试前必须在 `open-it/` 内单独执行 `pnpm install`。Rust 工具链另需 rustup stable。

## 自测与门禁

```bash
# 一键门禁（lint + 格式检查 + 前端测试）
pnpm check

# Rust 侧门禁（fmt --check + clippy -D warnings）
pnpm check:rust

# 前端逻辑（vitest）
pnpm test

# Rust 核心引擎（cargo test）
cd src-tauri/crates/openit-core && cargo test

# 前端构建
pnpm build

# 桌面应用开发模式（需 Rust + WebView2）
cd src-tauri && cargo tauri dev   # 或 pnpm tauri dev
```

## 结构速览

- `src/` — Vue 3 壳：自绘标题栏 + 标签条 + MRU 首页 + 命令面板 + 设置页 + 查看器（text / markdown / csv / word / xmind / pdf / image / media / model / hex）
- `src-tauri/crates/openit-core/` — 核心引擎（壳无关）：编码探测、mmap 会话、稀疏行索引、流式搜索
- `packages/types/` — 行协议 TS 镜像（bindings.ts 为旧实现参考件，现行契约以 `src/services/bridge.ts` 为准）

## 测试布局

前端测试在 `.test/`（与主仓 `.test/` 规范同构）；Rust 测试为 cargo 惯例内嵌 `#[cfg(test)]`。

## Lint / 格式

- 前端：eslint（flat config，`eslint.config.js`）+ prettier（`.prettierrc.json`，printWidth 120、无分号、单引号）。
  结构规则归 eslint，格式归 prettier（`skip-formatting` 桥接，规则不打架）。
- Rust：rustfmt 默认配置（`src-tauri/rustfmt.toml`）+ clippy `-D warnings`。
- `packages/types/bindings.ts` 是旧实现参考件，eslint 已豁免，勿按现行规范手改。
