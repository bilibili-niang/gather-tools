---
name: monorepo-manager
description: Monorepo 管理。依赖版本同步、工作区配置、跨包依赖分析、pnpm workspace 问题排查。
---

# Monorepo 管理器

## 何时使用

- 依赖版本不一致
- 跨包引用报错
- workspace 配置问题
- 新增/修改 packages 下的包

## 何时不使用

- 单包项目内的开发

## 本项目结构

```
frontAndBehind/
├── backend/                    # 后端 Monorepo（独立 pnpm-workspace.yaml）
│   ├── apps/crossPlatformBackend/   # Koa 后端（@pkg/koa-api）
│   └── packages/                    # @behind/common, @behind/utils
├── frontApps/                  # 前端 Monorepo（独立 pnpm-workspace.yaml）
│   ├── apps/admin/                  # Vue 3 管理后台（@pkg/admin）
│   └── packages/                    # @pkg/core, @pkg/ui, @pkg/styles 等 12 个包
├── mini-app/                   # 小程序 Monorepo（独立 pnpm-workspace.yaml）
│   ├── apps/admin/                  # Taro 小程序
│   └── packages/                    # @pkg/core, @pkg/ui 等
└── package.json                # 根快捷命令
```

**关键**：三个工作区**独立**，各自有 `pnpm-workspace.yaml`，优先在各自目录执行命令。

## 工作流程

### 1. 检测依赖版本不一致

```bash
# 检查各 workspace 的 package.json
# 重点关注：vue, typescript, vite, sequelize 等核心依赖
```

### 2. 内部包依赖协议

内部包必须使用 `workspace:*` 协议：

```json
{
  "dependencies": {
    "@pkg/ui": "workspace:*",
    "@pkg/core": "workspace:*"
  }
}
```

**禁止**使用固定版本号引用内部包。

### 3. 常见问题排查

**问题：跨包 import 找不到模块**

```bash
# 在对应工作区根目录重新安装
cd frontApps && pnpm install
```

**问题：包修改后其他包没更新**

```bash
# 重新构建被依赖的包
cd frontApps/packages/ui && pnpm build
```

**问题：TypeScript 类型找不到**

```bash
# 检查 tsconfig 的 paths 配置
# 确认包的 package.json 中 types/main 字段正确
```

### 4. 新增包检查清单

- [ ] 创建 `packages/<name>/package.json`，name 用 `@pkg/<name>`
- [ ] 在 workspace 的 `pnpm-workspace.yaml` 中注册
- [ ] 其他包如需引用，用 `workspace:*` 协议
- [ ] 确认 `exports` / `main` / `types` 字段正确
- [ ] 在 `frontApps/packages/` 下对应目录创建

## 项目内参考

- 前端 12 个包：core / ui / styles / utils / config / jsf / resume / decoration / file-utils / debug / markdown / ant-design-vue
- 后端 2 个包：@behind/common / @behind/utils
- 小程序 8 个包：core / ui / styles / utils / config / deck / survey / shared
