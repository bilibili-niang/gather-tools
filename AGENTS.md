# AGENTS.md

> 所有 AI 工具/CLI/IDE 的项目入口规则文件。详细规范在 `skills/` 目录。
> **每次任务开始前必读 `skills/INDEX.md`**，匹配当前任务加载对应 skill。
> **仓库已公开化（2026-12-17）**：不入库任何真凭据与敏感运维信息；独立产品线已迁出本仓（见 §14）。

---

## 0. 快速总览

- 本仓含 **3 个独立 pnpm workspace**：`backend/`、`frontApps/`、`mini-app/`（各自有 `pnpm-workspace.yaml`，非统一根 workspace）+ 根 `functions/`（CF Pages Function）。
- 独立产品线 `open-it/`、`game-roguelike/`、`ide/`（ZCode）、`scripts/` 已迁至 **`<本地私有目录>/`**（本地保留、不随仓提交，见 §14）。
- 每次任务先读 `skills/INDEX.md` 加载对应 skill 并告知中文名；无匹配 skill 必须先问用户。
- 常用命令：`pnpm adminBackend:dev`、`pnpm adminFront:dev`、`pnpm codeScope:dev`。
- 前端业务代码只从 `@pkg/ui` 导入，禁止直接引入 `ant-design-vue`。
- 样式禁止行内样式；写 `.scss/.css` 前先加载 `style-writing` 和 `css-variable-reference`。
- 新测试放 `.test/` 目录；公开化后 `.test` 被 gitignore 全局忽略（见 §10）。

---

## 1. 测试账号（AI 调试用）

| 账号 | 密码 | 说明 |
|------|------|------|
| `<生产管理员账号>` | 见私有密钥库 | 远程生产库真实管理员账号（isAdmin/roleId=1）；**账号与密码均不写入公开文档**，需要时向用户索取 |
| `admin` | `<本地测试密码>` | 本地测试管理员账号；真实口令不写入公开文档 |
| `guest` | `<本地测试密码>` | 本地测试普通用户账号；真实口令不写入公开文档 |

本地账号口令不在公开仓库维护；生产账号需用户授权后使用。

---

## 2. 项目定位（C 端）

- **面向 C 端消费者**（求职者/最终用户），非企业后台：**视觉吸引力 > 工程严谨**
- 移动端优先，但桌面端不能破；动效 0.2~0.3s，不要突变；暗色模式一等公民
- **禁止套 B 端思维**（表格密集/冷灰底/纯键盘操作/功能完整>体验流畅）
- 可参考风格：Notion / Linear / Raycast / 飞书 / 微信读书 / 小红书
- **冲突判定**：skill 规范与 C 端体验冲突时，以 C 端体验为准
- **品牌锁定（2026-09-07）**：中文站名 `攒点工具` / 英文代号 `zandian` / 域名 `fight4beauty.com`（子域 `zandian.fight4beauty.com`）；包前缀**保持 `@pkg/*` 不变**

---

## 3. AI 工作流（必读）

1. **每次任务开始前**：读 `skills/INDEX.md`，加载对应 `SKILL.md`（加载时输出中文名称）
2. **无匹配 skill**：必须先问用户确认意图，不要自行编造规则
3. **遇到不存在的规则**：先问用户 → 确认后输出新规则 → 继续任务
4. **执行中遇到分歧**：以 AGENTS.md + `skills/` 为权威，未覆盖的问用户
5. 默认**中文**输出

---

## 4. 语言与边界

| 工作区 | 说明 | 入口 |
|--------|------|------|
| `backend/` | Koa 后端 Monorepo | `apps/crossPlatformBackend/src/main.ts`（先 `initDatabase()`） |
| `frontApps/` | Vue 3 前端 Monorepo | `apps/admin/`（Vite，端口 3300）+ `apps/code-scope/`（Electron 静态检查客户端） |
| `mini-app/` | Taro 小程序 Monorepo | `apps/admin/`（H5/微信端；资源功能在 `packageShare` 分包） |

- `frontApps/apps/admin` 是 **B+C 混合单应用**：`views/admin/` 是后台管理；C 端页面（`views/landing` / `views/share` / `views/blog` / `views/history` / `views/tools`）同住此 app，共用一套 @pkg/ui 与主题
- **优先在各自工作区目录执行命令**，不要在根目录 `cd` 后执行
- **环境要求**：Node.js >= 18，pnpm@10.13.1（`packageManager` 字段锁定），MySQL >= 8.0

---

## 5. 常用命令

### 根目录快捷命令（转发别名）
```bash
pnpm adminBackend:dev        # Admin 后端（Koa，端口以 .env 实际为准；.env.development=3279）
pnpm adminFront:dev          # Admin 前端（Vite，端口 3300）
pnpm adminMini:build:h5      # 小程序 H5 构建
pnpm adminMini:build:weapp   # 小程序微信端构建
pnpm codeScope:dev / :build / :typecheck / :test   # CodeScope（vitest）
```

### 后端（`backend/apps/crossPlatformBackend/`，app 级才有）
```bash
pnpm adminBackend:dev / :prod / :start / :build / :lint / :typecheck
pnpm adminBackend:migrate          # 迁移执行器（默认连 .env；生产须 --allow-prod）
pnpm adminBackend:migrate:status   # 迁移状态（支持 --dry-run / --down <name>）
pnpm test:unit                     # 单测（并行）
pnpm test:http                     # HTTP 测试（--test-concurrency=2）
pnpm test:int                      # 集成测试（串行 --test-concurrency=1）
pnpm test                          # unit → int → http 全量
```
建表由启动时 `initDatabase()` 自动同步；结构变更一律走 `src/migrations/` 手写迁移（见 §8.1）。

### 运行单个测试文件
```bash
cd backend/apps/crossPlatformBackend && cross-env NODE_ENV=test dotenv -e .env -- tsx --test ../../.test/crossPlatformBackend/<子目录>/<文件>.test.ts
```

### 前端（`frontApps/apps/admin`，app 级才有）
```bash
pnpm adminFront:dev / :build / :build:test / :typecheck / :lint
```
`lint` 自带 `--fix`，会直接修改文件。

### 访问地址

| 应用 | 地址 |
|------|------|
| Admin 后端 API | http://localhost:30033（`.env` 默认；`.env.development` 端口 3279） |
| Admin 后端 Swagger | http://localhost:30033/swagger-html |
| Admin 前端（Vite） | http://localhost:3300 |

---

## 6. 部署与公开化红线

### 部署链路
- **后端自动部署**：push `main` 后由生产 webhook 拉取代码、安装依赖并重启 `admin-prod`；服务器地址、webhook 路径、部署目录和签名密钥见本地私有运维台账。**push main = 自动部署生产**，勿随意 push
- **GitHub Actions 已停用**（免费额度耗尽），workflow 文件仅遗留参考，勿 re-enable
- **Vercel**（前端备份通道）：`buildCommand: pnpm --filter @pkg/admin adminFront:build`，`outputDirectory: "dist"`。**`vercel.json` 有两份**（仓库根 + `frontApps/`）——rewrites/headers 改动必须两份同步
- **Cloudflare Pages 双通道（2026-10-30）**：push main 自动构建 → `zandian-d4p.pages.dev` + `zandian.fight4beauty.com`；输出目录必须填 `frontApps/apps/admin/dist`（填错产出空部署 1101）；SPA 兜底/缓存在 `frontApps/apps/admin/public/_redirects|_headers`
- **SEO 双域名（2026-11-20）**：站点级 SEO 标签按请求 Host 改写，**改 RULES 必须两处同步**——dev = `frontApps/apps/admin/vite-plugin-seo-host.ts`，生产 = 仓库根 `functions/_middleware.js`；sitemap/robots 由后端按域出双快照

### 生产 API 入口（play 域 DNS-only 直连，2026-12-12 起）
```
浏览器 → https://play.fight4beauty.com（CDN/DNS 直连生产后端）→ nginx → 本机后端服务
```
- 前端开关：`frontApps/apps/admin/.env.production` 的 `VITE_APP_BASE_API=https://play.fight4beauty.com`
- 改回 `https://api.fight4beauty.com` = 旧 CF Tunnel 链路，**已废弃**（api 域 502），勿作可用回滚
- WS 实时推送自动跟随 env 拼 `wss://play.fight4beauty.com/ws/realtime`
- **ping 不通 ≠ 链路不通**：CF 边缘屏蔽 ICMP，验链路必须 HTTP/WS 端到端

### 公开化红线（2026-12-17，.gitignore 强制）
- **真 `.env` 一律不入库**，仅 `.env.example` / `.env.*.example` / `.env.template` 模板入库；`backend/apps/crossPlatformBackend/.env.production` 仅留在部署服务器
- `.temp/`、`.test/`、`.screenshots/`、`_bmad/`、`*.miora`、`.workbuddy/memory/` 均不入库——**别再 `git add` 这些路径**（新测试文件需 `git add -f`，见 §10）
- 敏感 `.docs`（密钥/服务器/审计/备份等命名）被 .gitignore 拦截只留本地；运维密钥台账只保留在本地私有环境
- **只提交本次任务声明过的文件**，不要 `git add -A` 把他人改动或无关内容一并提交

---

## 7. 前端核心规则（强约束）

### 7.1 组件三层架构
```
业务代码（apps/） → @pkg/ui（ICE UI，CSS 前缀 ice-） → packages/ant-design-vue/（本地 fork）
```
- ✅ 业务代码必须从 `@pkg/ui` 导入：`import { Button, Modal } from '@pkg/ui'`
- ✅ CSS 前缀统一 `ice-`（`BaseApp` 中 `<ConfigProvider prefixCls="ice-">`）
- ⛔ 禁止 `import 'ant-design-vue'`；禁止 `ant-` 前缀；`packages/ant-design-vue/` 不可删除
- ⛔ 禁止 `@pkg/x/src/...` 深路径导入：只从包根导入；缺导出先补该包 `lib.ts`
- ⚠️ `lib.ts` 末尾 `export * from 'ant-design-vue'` 兜底 = 裸 antd 透传；裸透传组件**不随主题色联动**，主题强相关组件必须建封装 + scss 变量覆盖（先例 `components/pagination/`）

### 7.2 组件抽离
| 级别 | 存放位置 | 阈值 |
|------|---------|------|
| 基础 UI（无业务） | `frontApps/packages/ui/src/components/` | 2+ 项目使用 |
| 业务通用 | `frontApps/packages/core/src/components/` | 3+ 页面使用 |
| 页面组件 | `apps/xxx/src/views/xxx/components/` | 不抽离 |

### 7.3 样式约束
- **禁止行内样式**（零容忍）：`style="..."` / `:style` / `bodyStyle` 等
- **唯一例外（2026-11-26）**：运行时动态值经 CSS 变量注入豁免——`style={{ '--x': 计算值 }}`（进度/延迟/尺寸等 scss 无法承载的数据）；静态布局与颜色仍禁止
- 统一 `class + scss/less`，写在 `index.scss`；**CSS 变量严禁硬编码**，禁止 `--tw-*` 或自造变量
- **禁止 `rgba(var(--x), α)`**——统一 `color-mix(in srgb, var(--x) N%, transparent)`
- **禁止跨包 SCSS 互引**：主题联动一律走 CSS 变量
- 变量体系：通用管理后台 → `--ice-color-*`；手绘涂鸦风 → `--doodle-*`（设计系统见 `skills/`）；不确定先问用户
- 写任何 `.scss/.css` 前必须加载 `style-writing` + `css-variable-reference` 技能

### 7.4 TSX/JSX
- 支持 TSX 写法，**禁止** `h()` 函数渲染 DOM（例外：json-render `defineRegistry` 的 h 注入库契约，非业务手写）
- `.vue` `<script setup>` 中不支持 JSX；JSX 配置抽到独立 `.tsx` 文件

### 7.5 文件结构
- 单文件 > 1000 行抽离到 `当前页面/components/XXX/index.tsx`；页面私有组件放 `components/<PascalName>/index.tsx`

### 7.6 SearchTable 列表接口
- `useSearchTable` 统一 `requestURL`，禁止 `customRequest`；响应 `{ success, data: { records, total, current, size } }`
- 操作列统一 `useTableAction`，按钮 `icon + 文字` 或仅 `icon`，禁止 emoji
- **列表页高度（必须成对配置，缺一不可）**：纯列表页在 `routeMeta` 开 `fillHeight: true`，并在页面 scss 补 `st-*` 稳定化链——根 `display:flex; height:100%; min-height:0`，逐层 `.st-container / .st-body / .st-table-area` 设 `flex:1; min-height:0; overflow:hidden`，内层 `.st-table-area .st-table-area { overflow-y:auto }`。目的：把滚动锁在表体内部，筛选/分页常驻。范本 `views/admin/shareHealth/`、`views/admin/share/items/`。原理：宿主无界时 `table.tsx` 探测到宿主高度依赖表格内容，会主动放弃 `scroll.y`、把滚动交还整页；只有外层锁高 + 内层 flex 链齐全，内部滚动才成立。
- **例外**：图表/仪表盘页（`market/gold`、`market/quotes` 等 `useTabSearchTable` + K 线/热力图）保持整页滚动，禁止开 `fillHeight`（锁高会截断图表）。

### 7.7 API 请求
```typescript
reqToast({ showSuccess: false, errorMsg: '操作失败' })   // 成功不提示
reqToast({ successMsg: '删除成功', errorMsg: '删除失败' })
// ❌ 禁止 successMsg: ''（空串让 || 继续执行反而显示响应 msg）
// ✅ 例外：api 层已挂 reqToast 的接口（如 commonDelete 防双弹）传 successMsg: '' 不双弹
```

### 7.8 页面标题单一数据源（ESLint 强制）
- 管理后台页面禁止在内容里重复渲染菜单标题（`routeMeta.title` 已在左侧菜单展示）
- 页面主表格 `useSearchTable` config **禁止传 `title`**（`apps/admin/.eslintrc.cjs` no-restricted-syntax 强制）；仅同页多表格区分区块可豁免（先例 `views/admin/shareHealth/`）
- 弹窗 `title` 是弹窗语义，不受此约束
- **方法论**：架构防呆（改 API 让错误写法无效）> ESLint 静态拦截 > 文档引导

### 7.9 列表页增删改收敛
- 删除统一 `commonDelete`（`@pkg/utils` `dataProcessing.tsx`），视图层禁手写 `Modal.confirm` 删除
- 批量/非删除危险确认用 `useConfirmAction` + `assertBatchLimit(ids, 500, verb)`（批量上限 **500**）
- `useTableAction` 字段契约只有 `title / type?: 'danger'|'default' / icon / disabled / hidden / description / show / onClick`——传 `label`/`key`/裸 `danger: true` **静默失效**
- 本地/静态数据用 `dataSource?: (filterState?) => any[]`；`customRequest` 已剥离，禁止再写

### 7.10 多语言（i18n）
- 全站路由 history 模式（hash 已废）；C 端三语 `zh-CN`（默认 eager）/ `en-US` / `ja-JP`（动态 import），实例在 `frontApps/apps/admin/src/locales/`（vue-i18n@9，与 @pkg/core 共享实例）
- URL 语言前缀 `/:localePrefix(en|ja)?` 单棵路由树；`locales/localeUrl.ts` 的 `localeFromPath`/`withLocalePrefix` 解析回写；**字符串 redirect 必须转函数式回写前缀**
- 译文按域拆 JSON（`locales/<语言>/<域>.json`），**新增文案三语同步**，键集合 zh ⊆ en = ja
- 原根 `.test/` 两道 i18n 门禁已随公开化清理移除（`.test` 已被忽略），如需恢复从 git 历史取回

### 7.11 可检索注释
- 页面/组件文件头必须记录中文名、路由或菜单入口、职责、上游组件与数据源
- 长文件按常量、状态、工具函数、筛选/表格/操作、渲染区块补分区注释
- 关键按钮、卡片、列表区块注释同时写可见标签与 i18n key，便于从页面元素反查代码
- 注释只表达意图和检索锚点，不逐行翻译代码；组件名必须语义化，禁止 `componentName` 等占位名

---

## 8. 后端核心规则

### 8.1 Admin 后端（crossPlatformBackend）
- Koa 2.x + Sequelize 6 + MySQL，包名 `@pkg/koa-api`；路由用 **`koa-swagger-decorator` 装饰器**（不是 koa-router）
- 入口 `backend/apps/crossPlatformBackend/src/main.ts`（先 `initDatabase()`）；分层 `controller/ → service/ → repository/`
- **双 Token**：`Authorization`（Basic + JWT）+ `Blade-Auth`（纯 JWT）
- **Share 资源已 item 化**（`schema/share/ShareItem.ts` + `service/Share/ItemService/`）：C 端读路径以 `/share/items` 系为准，`/share/works` 仅旧深链过渡，**新接口勿基于旧 film/map 边聚合**
- **分类体系已退役**（breaking）：标签体系为唯一分类维度，Share 表已摘 `categoryId`
- **数据库时区口径**：库内 DATETIME 存**北京墙钟时间**，业务时间列禁做 UTC 换算；前端展示统一 `@pkg/core/src/utils/date.ts` 的 `formatDate`（禁原生 `toLocaleString` 系）
- 业务域在 `controller/<Domain>/`（Share 9 控制器 / Blog / Market / Workflow / PlayHistory / Quiz / Llm / PanCrawl / Cron / AuthGithub / AuthWeapp / Decorate / Resume / Tool / Upload / User / Seo 等）；common/ 无路由，提供 `ctxBody` / `commonResponse`
- **定时任务体系**（`src/cron/`）：scheduler 为 setTimeout + DB 状态落库，重启自动恢复。**新增任务类型三步**：`cron/jobs/` 建 `xxx.job.ts` 继承 `BaseJob` → `jobs/index.ts` 的 `jobRegistry` 注册 → 内置任务在 `cron/index.ts` 的 `BUILTIN_JOB_SEEDS` 补 seed。**调度已由工作流触发（workflowTrigger）统一拉动**，job 与工作流节点都是薄封装，业务实现写 service 层双方复用
- **工作流编排域**：`service/Workflow/RunEngine` + `nodeRegistry.ts`（一节点一文件，唯一扩展点 = 加执行器 + 注册一行）；触发三途径（页面手动 run / workflowTrigger cron / `POST /workflow/hook/:token` 免登录）；运行秒回 runId，进度走 WS `workflow:run:<runId>`
- **运行日志双写**：全级别日志写 `app_log` 表（log4js + `config/dbAppender.ts`）——排查后端行为必查该表
- **可变配置/凭据单一数据源**：一律存 `cron_config` 表（KV JSON，`CronConfigRepository.getJson/setJson`）；禁止 env → 文件 → DB 多级兜底链
- **数据库迁移治理**：结构变更走 `src/migrations/` 手写迁移 + `manifest.ts` 登记（`legacy:false`，新增禁标 legacy）；`sequelize.sync()` 只建缺失表/索引。**已发布迁移冻结**（`frozen-checksums.ts` 基线，改动即启动失败/测试红灯）；checksum 失配先按 SOP 核对 DDL 是否真落地再决定刷新（受控刷新 `--refresh-checksum` 须显式指定正确 env）；`@zandian/contracts`/`@behind/utils` 改动后须 `npm run build`
- **原生 SQL 白名单**（三类豁免，须注释登记理由 + replacements 绑定）：①运维 DDL/DB 特性；②JSON 路径聚合等 ORM 难等价表达；③手写迁移。仓储层其余禁 `sequelize.query`，业务查询下沉 repository
- 测试全量在 `backend/.test/crossPlatformBackend/`（fixtures/helpers/http/integration/setup/unit 六目录，`tsx --test`）

### 8.2 fileManagerServer — 已删除
2026-10-27 随项目整体移除（前后端目录、脚本、测试、CI）；gitignore 仍有其历史规则残留。历史实现溯 git 历史，旧文档描述勿参考。

### 8.3 响应契约
统一 `{ code, success, msg, data }`，列表 `data` 必须含 `records/total/current/size`。详见 `skills/backend-response-contract/SKILL.md`。
**类型真源**：`@zandian/contracts` 的 `response.ts`（`ResponseData`/`PaginationData`/`RequestPagination`）——禁止手写含 MyBatis 冗余字段的分页类型。

### 8.4 分页字段口径
请求与响应统一 `current/size`；禁止新写 `page/pageSize` 入参或映射层。兼容兜底读取（`q.current || q.page`）仅存量保留。

---

## 9. 公共包

### backend/packages
- `@behind/common`：路径、分页（`normalizePositiveInt`）、文件 IO、环境工具
- `@behind/utils`：全局错误处理（`ctxBody` 在 `error.ts`）等
- 业务语义代码（qrcode/countdown/mock）禁止进入通用包，禁止循环依赖

### frontApps/packages
- `@pkg/core`：useSearchTable / useTableAction / useModal / 路由注册 / 权限指令
- `@pkg/ui`：ICE UI 组件库（`ice-` 前缀）；`@pkg/styles` / `@pkg/config` / `@pkg/utils`
- `@pkg/jsf` / `@pkg/resume` / `@pkg/debug` / `@pkg/file-utils` / `@pkg/decoration` / `@pkg/markdown` / `@pkg/code-scope`

### mini-app/packages
- `@pkg/core` / `@pkg/ui` / `@pkg/styles` / `@pkg/utils` / `@pkg/config` / `@pkg/deck` / `@pkg/survey` / `@pkg/shared`

---

## 10. 开发调试约定

- **所有测试文件放 `.test/` 目录**，禁止散落源码目录；结构 `.test/<工作区或模块>/<测试类型>/`
- 后端测试全量在 `backend/.test/crossPlatformBackend/`；前端 code-scope 自带测试在 `frontApps/apps/code-scope/engine/tests/` + `.test/security/`
- ⚠️ **公开化后 `.test` 被 .gitignore 全局忽略**（含 `backend/.test/`）：已跟踪测试不受影响，**新增测试文件须 `git add -f`** 才能入库
- 运行时异常/复杂 bug 可临时 `console.log` / `logger.info` 调试，**排查完成后必须移除**，不要提交

---

## 11. 文档产出约定

- 文档放项目根 `.docs/<月>-<日>/`（如 `.docs/05-30/`），文件名中文，**禁止空格/下划线/括号**
- 必须用对应模板，详见 `skills/docs-convention/SKILL.md`
- `.docs/README.md` 索引由脚本自动生成，禁止手工登记；重建脚本 `gen-docs-index.mjs` 随 `scripts/` 迁至 `<本地私有目录>/scripts/`（在仓库根执行 `node <本地私有目录>/scripts/gen-docs-index.mjs`）
- 敏感运维类文档（密钥/服务器/审计/备份）不入库，只留本地
- 公开入库的文档、技能、注释、Swagger 描述和提交信息遵守 `skills/docs-convention` 隐私红线：不写真实凭据、个人信息、服务器情报、敏感日志或截图

---

## 12. Skills 体系

**所有 AI 编码/审查/调试指引存放于 `skills/` 目录**。任务前读 `skills/INDEX.md` 匹配并加载 `SKILL.md`，加载时告知中文名称。

- 高频 skill：`implementation-guide`（编码前强制流程）、`vue-component-dev`、`style-writing` / `css-variable-reference`、`use-search-table-modal`、`use-crud-form`、`backend-*` 系列、`code-review-checklist`、`bug-investigation` / `systematic-debugging`、`docs-convention`、`temp-scripts`、`page-design` / `frontend-design`、`share-resource-actions`——完整触发词表以 `skills/INDEX.md` 为准
- BMAD 方法论（原 `.claude/skills/bmad-*` 29 个）已随公开化清理移出本仓，如需使用在本地另行加载
- `.agents/skills/` 存 Anthropic 官方通用技能（skill-creator / frontend-design / docx 等）；**项目规范以根 `skills/` 为准**

---

## 13. 环境变量

| 文件 | 必需 | 关键变量 |
|------|------|---------|
| `backend/apps/crossPlatformBackend/.env` | 是 | `PORT`、`DATABASE_*`、`ADMIN_USER_*`、`WEAPP_*`、`AI_REVIEW_*`（LLM 审查 provider：stepfun/litellm/m3，dev 默认 m3 免费内网，生产 stepfun） |
| `frontApps/apps/admin/.env` | 可选 | `VITE_APP_NAME`、`VITE_APP_PROXY_TARGET`、`VITE_TENCENT_MAP_KEY` |
| `mini-app/apps/admin/.env` | 可选 | `TARO_APP_REQUEST_PROXY_TARGET` |

真 `.env` 本地自备（模板入库）；`.env.development` 后端端口 3279、键名 `USER_NAME`（非 ADMIN_USER_NAME）。

---

## 14. 其他注意事项

- **独立产品线已迁出本仓**（2026-12-17 公开化）：`open-it/`（Tauri 2 文件查看器）、`game-roguelike/`（Unity 肉鸽）、`ide/`（ZCode IDE）、`scripts/` 均移至 **`<本地私有目录>/`** 本地保留——涉及这些产品线去该目录工作；**不适用本仓 §7 前端规则**（open-it 自有 `--oi-*` token，game-roguelike 为 Unity 工程，ide 有独立 lint/门禁）
- `_bmad/`、`_bmad-output/`、`.temp/`、`.screenshots/`、`.log/` 等为本地目录（多数被忽略，不入库），勿当工程代码
- `CLAUDE.md` 仅是指针文件，指向本文件 + `skills/INDEX.md`，冲突时以本文件为准
- `opencode.jsonc`：OpenCode AI 工具配置；`RALPH_STATE.md`：Ralph 流程状态（模板态，普通任务忽略）
- 项目用 pnpm workspace，**不用** npm/yarn；根 `packageManager: pnpm@10.13.1` 锁定版本

---

## 15. AI 执行偏好

- 完成代码修改后，默认**不**主动运行构建命令；除非用户明确要求
- 默认**不**执行 TypeScript 类型检查（`typecheck`/`vue-tsc`/`tsc`）；除非用户明确要求
- 类型检查基线：admin 前端 vue-tsc 已清零——**任何改动不得引入新的 vue-tsc 错误**
- 可进行静态检查、差异检查和文件级校验，并如实报告未执行的构建验证
- **前端改动默认自己开浏览器自测**（dev 起页面点到修复为止，不接受"改完即交付"）。实操坑：Vue 程序化点击用 `el.click()`（dispatchEvent 不触发 onClick）；goto 同源 URL 不重渲染须 reload；vite HMR 重置状态先 reload 再操作
- **禁止兜底逻辑（用户铁律）**：任何业务逻辑不做兜底/防御性分支——数据契约要么完整有效要么整体无效，禁止对缺失字段补默认值、禁止"主路径+兜底路径"双实现、禁止 try/catch 吞错走备选。1 就是 1。契约版本变更用 key/版本号切换，不写格式兼容代码
- **跨链路共享概念单一真源**：身份判定、标题清洗、状态枚举、分页/时间口径等同一概念，全仓只允许一个权威实现。动这类逻辑前先全仓 Grep 定位真源并复用，禁止复制相似实现（两套口径必然在写路径分叉，曾酿双卡/未识别生产事故）。三道闸：①识别真源 ②委托调用（需扩展就在真源文件加导出）③已登记真源配 parity 测试防回潮。**现有登记**：`@zandian/contracts/response.ts`（响应/分页）、`@behind/common:normalizePositiveInt`（分页规范化）、`itemGroupKey.ts`（作品身份）、`cleanTitle.ts:cleanSearchQuery`（标题清洗）、`cron_config` 表（可变配置）、`date.ts:formatDate`（北京时间展示）、`TmdbMetaService:hasEffectiveSearchSignal`（查询词有效性守卫）、`recoverableNotFound.ts:RESOURCE_PACKAGE/analyzeBlindspot`（非影视资源判定）
- **验证必须同数据源**：评估识别/匹配修复效果时，离线复刻必须走与生产完全相同的数据源链路（含缓存/守卫/选优层），禁止用 `meta-search` 实时接口替代真实 `tmdbGet + tmdb_meta_cache + guardFirstHitByTitle`；结论以真实链路实证为准

---

## 16. 登录密码加密流程

> 前端登录**禁止**对密码做 md5 加密，必须发送**明文**给后端。

- 后端 `/api/user/login` 按数据库存储格式自动校验：`$2...` → bcrypt；32 位 hex → md5
- 历史注意：曾误删前端 md5 加密，经核实后端统一接收明文，**该删除是正确的**，不要恢复前端 md5

### 16.1 GitHub OAuth 登录/绑定（2026-10-28 上线）
- 流程：登录弹窗 → `GET /api/auth/github`（302）→ 回调 → 302 前端带一次性 `github_ticket` → `exchange` 换 token+userInfo → `setAuth`；绑定走账号设置页，成功回跳**发起页**（`github_bind=ok`/`github_error`）
- **配置单一数据源**：`cron_config` 表 key `github_oauth`；state/ticket 存后端进程内存，授权入口/callback/exchange 必须同一后端实例——本地开发经 `GITHUB_OAUTH_BASE` 直连生产后端，勿打本地后端
- 生产坑：服务器出站 `github.com:443` 被墙，exchange 走 IP 直连 + SNI；`api.github.com` 不受影响
- 前端落点 `composables/useGithubCallback.ts`（根组件 setup 顶层消费）；清 URL 参数须等 `router.isReady()` 且用 `currentRoute.path`

---

## 17. 实战代码模式（来自真实代码）

### 17.1 页面路由元数据
页面文件同文件导出 `routeMeta`，`router/auto.ts` 自动收集，不写集中路由表。常用字段：`title/icon/order/requiresAuth/permission/hideInMenu/hideInProd/keepAlive/purePage` + SEO 三件套。

### 17.2 异步批量任务 + WS 进度推送
HTTP 接口秒回 `{ jobId, total }` 不长阻塞 → 前端 `realtimeClient.subscribe('share:<task>:<jobId>:progress'|':finished')` → **必须配安全超时** `setTimeout(total * 单条估时 + 30~60s)` 超时提示转后台 → `message.loading({ key, duration: 0 })` 固定 key 复用 → 完成 `refresh()`。模块级 `xxxActive` 防并发重入；`onBeforeUnmount` 退订（WS 无重放，断线丢事件）。参考 `views/admin/share/list/index.tsx`。

### 17.3 useSearchTable 多选批量
- `table: () => ({ rowSelection: makeRowSelection(), columns })` **必须函数式**，`rowSelection.selectedRowKeys` 引用外部 `ref`
- 插槽写 `useSearchTable(config, { toolbar: renderToolbar })`，toolbar 也是渲染函数
- `onInterceptRequest` 转换参数：空串/null → undefined，数字枚举 `Number()` 显式转换
- 动态展示列：`config.columnSettings` 按 `config.key` 持久化 localStorage（`st-columns:<key>`）

### 17.4 后端请求参数规范化
统一 `@behind/common` 的 `normalizePositiveInt`（禁止再复制 `normalizePage` 小工具）；分页 size 上限 100；列表接口固定 `status: SHARE_STATUS.ONLINE`（C 端只看已上架）。

### 17.5 后端 Controller 三件套
`@routeConfig` + `@responses(commonResponse(...))` + try/catch `ctxBody`；错误码透传 `e?.code || ResponseCode.INTERNAL_ERROR`；计数用 `Model.increment` 原子自增；副作用富化 `void service.xxx().catch(log)` fire-and-forget；Controller 内禁写 SQL。

### 17.6 鉴权中间件选型
- 全局 `jwtMiddleware` 只解析不强制；路由级 `jwtMust` 强制登录（dev 仅回环地址放行）
- 管理接口统一 `jwtMust + roleMust('admin')`；唯一例外博客作者接口 `roleMust('editor','admin')`；`permissionMust`/`@RequirePermission()` **不存在**
- `share:manage` 仅用于 WS 订阅鉴权（`main.ts` `authorizeSubscription`）

### 17.7 前端请求层
axios 自定义 config：`ignoreLogin` / `noToken` / `silent401`；双 token 从 localStorage 读（`Authorization` 含 Bearer 前缀 + `Blade-Auth` 纯 JWT）；401 走 `openLoginModal`/`waitForLogin`。

### 17.8 响应链式判断（ResponseChain）
`const res = await api(); if (!res?.isSuccess()) {...}; res.getData()`。`@pkg/utils` 对 `@pkg/ui` 是函数内 dynamic import（防 ESM 循环依赖），不要改顶层 import。

### 17.9 WS 实时通道
单例 `RealtimeClient`，token 拼 `?token=`；断线自动重连 + 订阅重发；事件带 `sequence`/`eventId` **无重放**，消费方自兜底（§17.2 安全超时）。

### 17.10 useModal 命令式弹窗
```tsx
let modal: { close?: () => void } | null = null
modal = useModal({
  title: '资源详情', width: 760, rootClassName: 'admin-share-detail-modal',
  content: () => <SomeModal onClose={() => modal?.close?.()} />,
  actions: () => (<><Button type="primary" onClick={...}>确定</Button><Button onClick={() => modal?.close?.()}>关闭</Button></>)
})
```
`content`/`actions` 必须**渲染函数**（惰性求值）不是 VNode；`rootClassName` 配合页面 scss 穿透。

### 17.11 后端 404 / SPA 回退
中间件链：koaBody → logger → CORS → jwt → 静态资源 → 主路由 → /api → SPA 回退（按 `/mini-app`→`/yesong-admin`→`/admin`）→ 404。404 按 Accept 协商：浏览器 302 前端站 / API 返回 JSON 契约；非白名单 404 落库 `illegal_request`（调试别被采集干扰）。

### 17.12 前端 API 目录组织
`api/<模块>/index.ts` + `api/index.ts` 聚合；类型 `ResponseData<D>` / `ResponsePaginationData<T>` / `RequestPagination<T> = { current, size } & T`。

### 17.13 数据库/模型技巧
- `sync({alter:true})` + 列级 `unique` 会产生重复索引——唯一索引定义在**表级 indexes**
- 状态枚举后端 `@/config/shareEnums` / 前端 `@/constants/share`，两处人工保持一致
- 新模型必须注册进 `config/db`，否则启动差集 DROP 会清表

### 17.14 开发环境坑
- 公司环境 shell 代理不通外网，外部 HTTP 让**后端 Node 代发**；Git Bash curl 传中文变 U+FFFD（先 Write 写文件再 `curl -d @file`）
- **项目没有 Tailwind**；transition/animation 内禁用 `var(--ease-out)` / `var(--default-transition-duration)` / `var(--blur-*)`（全仓无定义，声明整条静默失效）。可用 token：`--interaction-easing`（cubic-bezier(0.32,0.72,0,1)）、`--interaction-transition`（220ms）、`--text-xs/sm/base/lg/xl`、`--font-weight-*`、`--radius-xs`（定义于 `packages/ui/src/styles/settings.scss`）；**新代码不要再写兜底值**
- `.temp` 临时脚本用 `createRequire` 引 app 依赖（脚本在 app 目录外解析不到 pnpm 依赖）
- pan-crawl 等部分路由挂在 `/api` 前缀下，前端路径写 `/api/pan-crawl/...`
- vite 会混缓存 workspace 包源码，改包后不生效先 `touch` 入口文件；跨重载单例用 `globalThis` 挂载；`resolve.dedupe: ['vue','vue-router','pinia']` 保持

### 17.15 @pkg/ui 主题覆盖写法
cssinjs 规则 `:where(<hash>)` 只把 hash 段特异性归零——覆盖用同元素双类开头 `.ice-pagination.ice-pagination .ice-pagination-xxx`；覆盖写在封装组件 `style.scss` 并在 `lib.ts` 显式导出遮蔽兜底（参考 `components/pagination/`）。

### 17.16 @pkg/ui 用法坑
- `Input` 无 `TextArea` 静态子组件，多行写 `type="textarea"`；封装组件暴露 v-model 必须显式映射
- `Tag` 有 `color="primary"`；静态/命令式弹窗（`Modal.confirm`）脱离主题会露 antd 默认蓝，要补容器链覆盖
- 暗色下 `--ice-color-primary-50/100/200` 固定浅色阶，暗底上用会浅底浅字——改用 `color-mix(var(--ice-color-primary) N%, transparent)`

### 17.17 布局与 SearchTable 高度
固定高度 flex 滚动容器子项必须 `flex-shrink: 0`；`SearchTable` 的 `scroll.y` 靠宿主容器测量，高度链"auto↔固定"摇摆会测量循环收敛失败。移动端断点 **768**（`MainLayout/style.scss`、`styles/design-tokens.scss`）。

### 17.18 Share 元数据与仓储层纪律
- 读路径以 `share_item` 为准；元数据多源 `service/Share/MetaProvider/`（TMDB/Google Books/Steam 等，外部 API 走 CF Workers 反代 + HMAC，密钥存 `cron_config`）；provider 请求须带 `Referer`
- 仓储层禁原生 SQL（白名单见 §8.1）；works 聚合用子查询分页 + 轻量 COUNT + SQL 投影

### 17.19 工具箱注册表模式
`src/constants/tools` 的 `TOOL_REGISTRY` + `TOOL_CATEGORIES` 驱动（`RELEASED_WAVE` 控上线波次，新增工具**不改此值**）；新工具 = 建目录 `views/tools/<key>/` + 注册表登记一行，门户/搜索自动出现；工具全部本地计算、数据不出浏览器。

### 17.20 事件/标签色约束（market 等）
ECharts 一律走 `views/market/chartTheme.ts` 适配（禁自起 `echarts.init`）；事件 Tag 色只用 antd 合法状态预设（success/processing/error/default/warning，`color='danger'` 非法会渲染成透明底白字）。
