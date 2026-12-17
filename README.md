# 攒点工具 | fight4beauty.com

> 面向 C 端用户的工具站全栈 Monorepo（**front-and-behind**）。核心业务是**网盘资源聚合与分享**（自动爬取 → 链接验活 → 提取码找回 → C 端展示），辅以简历、天气、装饰装修等多个工具域。

[![Vue 3](https://img.shields.io/badge/Vue-3.3+-green.svg)](https://vuejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18+-orange.svg)](https://nodejs.org/)
[![Koa](https://img.shields.io/badge/Koa-2.x-red.svg)](https://koajs.com/)
[![pnpm](https://img.shields.io/badge/pnpm-10.13.1-yellow.svg)](https://pnpm.io/)

---

## 项目简介

**攒点工具**（线上站 [fight4beauty.com](https://fight4beauty.com)）是一个面向 C 端消费者的工具集合站，当前主业务线：

1. **网盘资源分享（Share）**：自动爬取百度/夸克/阿里云盘等网盘分享链接 → 探测真实标题与文件树 → TMDB 元数据匹配 → C 端首页/搜索/详情页展示
2. **链接质量保障**：定时链接有效性检测（linkStatus 角标）、失效资源补探、**提取码反搜找回**（反搜第三方收录页配对候选码 → 网盘官方接口实证 → 验证通过才回填）
3. **管理后台**：分享资源管理（批量上下架/检测/匹配/找码）、网盘爬取任务调度（2026-10-22 起由工作流编排统一触发）、权限/菜单/角色管理
4. **其他工具域**：在线简历（Resume）、天气（高德）、装修（Decorate）、3D 车、假期、图标等

三块独立工作区：

| 工作区 | 说明 |
|--------|------|
| `backend/` | Koa + Sequelize 后端 Monorepo（管理后端单应用） |
| `frontApps/` | Vue 3 + Vite 前端 Monorepo（C 端 + 管理端 + CodeScope） |
| `mini-app/` | Taro 小程序（H5 / 微信端） |

> 独立产品线 `open-it/`（Tauri 桌面）、`game-roguelike/`（Unity 游戏）、`ide/`（ZCode）、`scripts/` 已于 2026-12-17 公开化时迁出本仓，仅本地保留（`R:/frontAndBehind-local-only/`），不随仓库提交。

---

## 当前功能

| 功能模块 | 状态 | 说明 |
|---------|------|------|
| 网盘资源自动爬取 | ✅ | PanCrawl 提链器 + 关键词搜索（默认 provider 由管理端在 cron_config 配置），调度由工作流编排（workflowTrigger）统一触发 |
| 资源链接验活 | ✅ | 百度/夸克/阿里云盘探测（含文件树递归）、linkStatus 角标、失效补探 |
| 提取码反搜找回 | ✅ | 反搜收录页配对候选码 → 官方接口实证 → 回填（百度/夸克） |
| TMDB 元数据匹配 | ✅ | 自动 + 手动匹配，海报墙/影片信息富化 |
| C 端资源首页/搜索/详情 | ✅ | 文件树门槛、排序（最新/最热/最近更新）、已读标记、返回不刷新 |
| 管理后台批量操作 | ✅ | 批量上下架/链接检测/TMDB 匹配/提码找回，WS 实时进度 |
| 用户/权限系统 | ✅ | JWT 双 Token、RBAC 角色权限、数据权限 |
| 在线简历 | ✅ | 多模块编辑、模板、云端保存 |
| 微信小程序 | 🚧 | Taro 骨架已就绪，页面开发中 |

---

## 技术栈

### 后端（`backend/`）
- **Admin 后端**（`apps/crossPlatformBackend`，包名 `@pkg/koa-api`）：Koa 2.x + koa-swagger-decorator + Sequelize 6 + MySQL，分层 `controller → service → repository`
- **实时推送**：WebSocket（`/ws/realtime`），异步批量任务进度
- **日志**：log4js 双写（文件 + `app_log` 表，`dataClean.job` 定期清理）
- **API 文档**：Swagger（`/swagger-html`）

### 前端（`frontApps/`）
- **框架**：Vue 3 + TypeScript + TSX（页面/组件以 `.tsx` 为主）
- **构建**：Vite 5（**不用 webpack**）
- **UI**：ICE UI（`@pkg/ui`，本地 fork ant-design-vue 二次封装，CSS 前缀 `ice-`）
- **状态/路由**：Pinia + Vue Router 4（路由按页面 `routeMeta` 导出自动收集）
- **样式**：SCSS + CSS 变量体系（`--ice-color-*`），禁止行内样式与硬编码颜色

### 小程序（`mini-app/`）
- Taro 3 多端（H5 / 微信小程序）

---

## 项目结构

```
front-and-behind/
├── AGENTS.md                   # ⭐ AI/开发权威规则（每次任务必读）
├── CLAUDE.md                   # Claude Code 速查指针
├── backend/                    # 后端 Monorepo
│   ├── apps/
│   │   └── crossPlatformBackend/   # Admin 后端（Share/PanCrawl/Cron/Resume 等 23 个业务域）
│   └── packages/
│       ├── shared/  utils/          # 分页/路径/全局错误处理
├── frontApps/                  # 前端 Monorepo
│   ├── apps/
│   │   ├── admin/                   # 主应用（C 端 landing/share/blog/tools 等 + admin 管理端）
│   │   ├── code-scope/              # CodeScope 静态审查客户端（Electron + ts-morph）
│   │   └── file-manager/            # 已删除（2026-10-27，历史实现溯 git 历史）
│   └── packages/
│       ├── core/                    # useSearchTable / useTableAction / useModal / 路由注册
│       ├── ui/                      # ICE UI 组件库（@pkg/ui）
│       ├── styles/ utils/ config/   # 样式系统（--ice-color-*）/ 工具 / 配置
│       └── jsf/ resume/ decoration/ markdown/ ...
├── mini-app/                   # 小程序 Monorepo（apps/admin + packages）
├── skills/                     # 项目级 AI skills（INDEX.md 总目录）
├── functions/                  # CF Pages 仓库根 Function（_middleware.js 按 Host 改写 SEO）
├── .docs/                      # 开发文档（按 <月-日> 分组）
├── .temp/                      # 临时脚本（须带 readme，随代码提交）
├── .test/                      # 测试文件统一目录
└── .github/workflows/          # CI 已停用仅遗留（部署走 webhook，见 AGENTS.md §6）
```

---

## 快速开始

### 环境要求

- Node.js >= 18、pnpm@10.13.1（`packageManager` 字段锁定，**不用 npm/yarn**）
- MySQL >= 8.0（Admin 后端）

### 启动

```bash
pnpm install                  # 根目录装依赖

# 根目录快捷命令（转发到各工作区）
pnpm adminBackend:dev         # Admin 后端（默认 30033；.env.development 为 3279）
pnpm adminFront:dev           # Admin 前端（3300）
pnpm adminMini:build:h5       # 小程序 H5 构建
```

### 访问地址

| 应用 | 地址 |
|------|------|
| Admin 后端 API | http://localhost:30033 |
| Swagger 文档 | http://localhost:30033/swagger-html |
| Admin 前端 | http://localhost:3300 |
| Admin 前端 | http://localhost:3300 |

### 环境变量

- **`.env*` / `.temp/` 实际入库**（私有仓，用户明确要求全提交）：`.gitignore` 虽有排除规则，但 13 个 `.env` 早已 `git add -f` 跟踪，`.temp/<脚本名>/` 随任务提交——改动时只 stage 与本次任务相关的文件
- Admin 后端必须：`PORT`、`DATABASE_*`、`ADMIN_USER_*`、`WEAPP_*`
- 配置项明细见 `AGENTS.md` §13

---

## 部署架构

```
浏览器 → https://www.fight4beauty.com   （Vercel / CF Pages，前端静态）
       → https://play.fight4beauty.com  （CF 灰云 DNS-only → <SERVER-IP>:443 首尔新机 → nginx → 127.0.0.1:30033）
```

- **前端**：Vercel + Cloudflare Pages 双通道自动部署（push `main`；详见 AGENTS.md §6）
- **后端**：webhook 链路（push `main` → 首尔新机 `<SERVER-IP>:9000` webhook → git pull → 容器内 pnpm install → 重启容器，详见 AGENTS.md §6）；GitHub Actions 已停用仅遗留
- **WS 推送**：`wss://play.fight4beauty.com/ws/realtime` 走 DNS-only 直连（零函数、无 30s 超时限制）
- **旧 CF Tunnel 链路已废弃**：`api.fight4beauty.com` 当前 502（新机未装 cloudflared），无需保留 `/etc/cloudflared/config.yml`；服务器/数据库详情见 `.docs/服务器信息.md`

---

## 开发规范

**一切规范以 [`AGENTS.md`](./AGENTS.md) 为权威**，本节仅速查。

- 提交信息：`type(scope): 中文描述`，正文 `- ` 前缀列变更（type：feat/fix/docs/style/refactor/perf/test/build/ci/chore）
- 前端：业务代码只从 `@pkg/ui` 导入组件；禁止行内样式；样式写独立 `.scss`；页面组件 `.tsx`
- 后端：Controller 三件套（`@routeConfig` + `@responses(commonResponse)` + `ctxBody`）；列表接口统一 `records/total/current/size`
- 测试：统一放 `.test/` 目录
- 文档：`.docs/<月-日>/`，文件名中文、禁空格/下划线/括号
- AI 协作：任务前读 `skills/INDEX.md` 加载对应 `SKILL.md`

---

## 测试账号（本地调试）

| 账号 | 密码 | 说明 |
|------|------|------|
| `admin` | `123456` | 本地管理员 |
| `guest` | `123456` | 本地普通用户 |

---

**维护者**：Icestone
**最后更新**：2026-10-27
