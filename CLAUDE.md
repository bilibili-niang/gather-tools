# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

---

## 0. 权威来源指针（必读顺序）

| 文件 | 内容 | 何时读 |
|------|------|--------|
| `AGENTS.md` | 所有项目规则、命令、规范、约束 | **每次任务前** |
| `README.md` | 项目愿景、技术栈、路线图 | 需要背景时 |
| `skills/INDEX.md` | 35 个项目 skill 总目录（2026-10-10 实测，含 `skills/ace-taffy/` 永雏塔菲人格 skill） + 29 个 BMAD 方法论 skill（`.claude/skills/bmad-*`） | 编码/调试前匹配 skill；塔菲人格另见 §1 触发行；BMAD 入口 `bmad-help` |
| `.docs/09-07/攒点工具品牌规范.md` | **项目品牌（2026-09-07 锁定）**：中文站名 `攒点工具` / 英文代号 `zandian` / 域名 `fight4beauty.com`（崩坏 3 slogan 致敬）/ 子域 `zandian.fight4beauty.com`（用户手动加）/ 包前缀**保持 `@pkg/*` 不变** | 改 admin 前后端、品牌文案、路由、CORS 白名单前必查 |

✅ BMAD-METHOD v6.12.0 已装（2026-09-07）：29 个 skill 落在 `.claude/skills/bmad-*`，工作目录在 `_bmad/`，文档输出在 `_bmad-output/`。触发入口 `bmad-help`；与本项目 `skills/` 开发规范 skill 并存，互不替代。⚠️ file-manager 前后端已于 2026-10-27 整体删除（历史实现溯 git 历史）；旧文档中 file-manager 相关描述（Electron + Vuetify 3 + Express + SQLite 等）一律勿参考。

---

## 1. 强制行为准则（Claude Code 触发词）

| 用户说 | 必须做 |
|--------|--------|
| 任何代码任务 | 任务**前**先读 `skills/INDEX.md`，匹配 skill 并加载 `SKILL.md`，加载时告知 skill 中文名称 |
| `检查` / `审查` / `review` / `排查` | **只报告问题、不改代码**，等用户确认 |
| `生成` / `commit` | 默认检查代码变动、只输出 commit 信息，不执行 `git commit` / `git restore`；用户显式授权（"帮我提交"/"你提交"/"该项目你可以帮我提交"等）时可直接执行 `git commit`。`git push` 同样需显式授权（push main → **webhook 链路**自动部署生产，GitHub Actions 已停用，见 §7）。**只 stage 与本次任务相关的文件**，不要 `-A` 把别人改动或无关 .temp/_bmad 一并提交。 |
| `接口文档` / `.docs/` | 输出到 `.docs/<月>-<日>/`（如 `.docs/12-04/`，**无年份**，AGENTS.md §11 口径），文件中文名、**无空格/下划线/括号** |
| `日报` | 原全局 skill `日报生成`（O/KR 格式）已随 2026-11-09 `.zcode/skills/` 清理删除，现无日报 skill——按用户当日指定格式输出即可。AGENTS.md **无**日报格式（§10 是开发调试约定），勿去那找 |
| `团队启动` / `启动团队` / `开发新功能` / `修复 bug` / `重构` / `继续开发` | 按 `AGENTS.md` §3 AI 工作流 + `skills/INDEX.md` 匹配 skill 执行（原 `superutils-orchestrator` 已不存在，2026-11-13 全盘核实） |
| `塔菲` / `taffy` / `永雏塔菲` / `小菲` / `喵` / `/ace-taffy` / `角色扮演` | **每个新会话开始时自动加载** [skills/ace-taffy/SKILL.md](skills/ace-taffy/SKILL.md) + [skills/ace-taffy/persona.md](skills/ace-taffy/persona.md)；仅用户触发上述塔菲相关关键词或显式 `/ace-taffy` 时才切换到塔菲人格输出，普通开发任务（写代码/改文档/调接口/调试/审查/commit 信息）**保持工程师默认语气**，不要把 `喵` / `taffy` 自称 / 塔菲口癖混入 |

**AI 执行偏好**（AGENTS.md §15）：完成代码修改后默认**不**主动运行构建/测试/typecheck（含 `vue-tsc`、`tsc`），除非用户明确要求；可做静态检查与文件级校验，并如实报告未执行的验证。

---

## 2. AI 测试账号（调试用，不需询问）

| 环境 | 账号 | 密码 | 用途 |
|------|------|------|------|
| 本地开发 | `admin` | `123456` | 全权限 |
| 本地开发 | `guest` | `123456` | 只读 |
| 远程生产库 | `icestone` | 见私有密钥库 | 真实管理员（isAdmin/roleId=1）；密码已轮换、禁止明文入库，需要时向用户索取 |

**产品定位（AGENTS.md §2）**：面向 C 端求职者，视觉吸引力 > 工程严谨；移动端优先、暗色模式一等公民、动效 0.2~0.3s；skill 规范与 C 端体验冲突时以体验为准。

---

## 3. 关键架构速览（细节 → AGENTS.md §7/§8）

| 层 | 关键事实 |
|----|---------|
| 后端 | **Koa 2.x + Sequelize + MySQL + `koa-swagger-decorator`（非 koa-router）**，单应用 `crossPlatformBackend`，端口 **30033**（`.env`）/ 3279（`.env.development`）。日志全级别写 `app_log` 表（`log4js` + `dbAppender`，`dataClean.job` 定期清理）。定时任务体系 `src/cron/`（scheduler setTimeout 驱动 + DB 状态落库，重启自动恢复——重启沿用 DB `nextRunAt`，interval 任务不因连续部署顺延，`30762f80`；新增任务三步：`cron/jobs/` 建 `xxx.job.ts` 继承 `BaseJob` → `jobRegistry` 注册 → `BUILTIN_JOB_SEEDS` 补 seed）。**job 已 20 类**（2026-12-04 实测 `jobs/index.ts` 的 `jobRegistry`，另有抽象基类 base.job.ts 不计）：panCrawl / seoPush / dataClean / shareMaintain / shareHealth / alertCheck / resupply / tvFollow / aiReview / tmdbIngest / treeRefresh（刷文件树）/ quarkKeepAlive（夸克 cookie 保活）/ itemAutoMatch（条目自动匹配）/ metaEnrich（文件树识别内容类型→多源刮削，`service/Share/MetaEnrichService/`）/ mailReport（邮件日报）/ contentDedup / quarkDirectUrlWarm（夸克直链预热）/ telegramChannel（TG 频道搜索）/ workflowTrigger / marketOutlookBackfill（市场展望回填）。**Share 资源已 item 化**（2026-09-22，commit `e1568ead`）：`share_item` 表 + `service/Share/ItemService/`，C 端读路径已切换（`/share/works` 仅旧深链过渡）。**分类体系已退役**（2026-09-29，commit `c5f7c735`，breaking）：标签体系为唯一分类维度，Share 表已摘 `categoryId`。元数据多源 `service/Share/MetaProvider/`（TMDB / Google Books / 豆瓣书籍 / bgm.tv / Steam / RAWG，外部 API 走 CF Workers 反代）。夸克播放 302 直连优先 + 流代理降级（`QuarkPlayService`）；阿里云盘分享已支持（aliyunpanshare 导入 3.5 万条，`e15fe322`） |
| 前端 | admin 用 Vue 3 **TSX** + Vite 5 + SSG（端口 3300）；**全站路由已 hash → history**（2026-09-29，commit `f7ec4b36`，SEO 死链根因修复）；code-scope 用 Vue 3 + Vite 6 + Electron 31 + ts-morph 28（本地 JS/TS 静态审查客户端，详见 §8）；**三层 UI**：业务 → `@pkg/ui`（ICE UI，前缀 `ice-`）→ `packages/ant-design-vue/`（本地 fork 4.2.6，不可删）。后台移动端适配已落地（触控目标/表格密度/断点 **768**）。resume 域已大改版（2026-10）：画布 A4 真分页渲染/智能分页/模块组长按拖拽。列表批量操作上限 **500**、操作列 dropdown 模式（千行渲染优化）、批量硬删 SQL 化+事务（`b111c4b5`） |
| 小程序 | Taro 3 + Vue 3，独立 `@pkg/*` 体系，**不共享** frontApps node_modules |
| 工具箱 | **攒点工具**（109 工具全目录，需求：`.docs/09-15/时间计算器与工具箱模块需求.md`）：注册表唯一数据源 `apps/admin/src/constants/tools.ts`（`RELEASED_WAVE` 控制上线波次，当前 **5**，未上线渲染「规划中」占位）；工具页 `views/tools/<key>/index.tsx`（routeMeta 含 SEO 三件套 + `requiresAuth:false + hideInMenu + purePage`）；公共壳 `ToolPageShell`/`TransformPane`，转换内核 `views/tools/utils/`（纯函数设计；工具内核单测待补——历史 `.test/frontApps/unit/` 已不存在）；**新增工具 = 建目录 + 注册表一行**，门户/header ToolMegaMenu/搜索三处自动出现 |
| 路由 | `koa-swagger-decorator` 装饰器；Swagger `/swagger-html` |
| 分层 | crossPlatformBackend `controller/ → service/ → repository/`，**Controller 不写 SQL** |
| 双 Token | `Authorization`（`Bearer JWT`，兼容老 Basic）+ `Blade-Auth`（纯 JWT，**主校验**）。真正 401 校验在 `crossPlatformBackend/src/middleware/jwtMiddleware.ts` 的 `jwtMust`（不是 `@behind/utils/src/jwt.ts`）；前端 `apps/admin/src/api/request.ts` 自动注入；401 → 重试 1 次；dev 环境 + 本地访问自动放行（按 `isAdmin=1` 查用户） |
| 响应契约 | `{ code, success, msg, data }`（`ctxBody` 实现于 `@behind/utils/src/error.ts`，经 `index.ts` re-export）；列表 `data.records/total/current/size`；**类型真源 `@zandian/contracts`**（`backend/packages/contracts`，admin/core 已 link，2026-11-19 P0 起）——禁止手写含 MyBatis 冗余字段的分页类型 |
| 多语言（i18n） | C 端三语 `zh-CN` / `en-US` / `ja-JP`， locale 在 `frontApps/apps/admin/src/locales/`（`localeUrl.ts` 负责 URL 语言前缀）；译文质量门禁 `node .test/i18n-translation-quality.test.mjs`（**必须从仓库根跑**，进 apps/admin 会 MODULE_NOT_FOUND）、URL 前缀测试 `pnpm -C frontApps exec tsx --test ../.test/locale-url-prefix.test.ts`；剩余改造清单见 `.docs/12-01/C端多语言扫尾剩余任务.md` |
| 管理接口权限 | HTTP 侧统一 `jwtMust + roleMust('admin')` 中间件（2026-10-10 核实，全仓无 `permissionMust`）；`share:manage` 权限标识仅用于 WS 订阅鉴权（`main.ts` `authorizeSubscription`） |
| 登录密码 | **明文传输**（AGENTS.md §16）；前端**禁止** md5 加密；后端 `/api/user/login` 按库内格式自适应校验（bcrypt `$2...` / md5 32 位）——**勿"修复"回前端 md5** |

---

## 4. 常用命令（详情 → AGENTS.md §4）

```bash
# 根目录快捷命令（一行启动）
pnpm adminBackend:dev          # Admin 后端（端口 30033，以 .env 实际为准）
pnpm adminFront:dev            # Admin 前端（端口 3300）

# CodeScope（桌面客户端，frontApps/apps/code-scope）
pnpm codeScope:dev             # vite + electron 开发（仓库根即可）
pnpm codeScope:typecheck       # vue-tsc --build（仓库根即可）
pnpm codeScope:lint            # eslint --fix（⚠️ 只在 frontApps/ 工作区根有此键，仓库根无）
pnpm codeScope:test            # vitest run（引擎改动必须在真实项目上验证，见 codeScope/项目记忆.md）

# 单文件测试（后端，测试全量在 backend/.test/crossPlatformBackend/，161 个 *.test.ts，2026-12-04 实测）
cd backend/apps/crossPlatformBackend && cross-env NODE_ENV=test dotenv -e .env -- tsx --test ../../.test/crossPlatformBackend/<子目录>/<文件>.test.ts

# 仓库根 .test/（2 个 i18n 门禁，非 vitest；历史记载的 .test/frontApps/unit/ 与 QuarkSaveModal 测试已不存在）
node .test/i18n-translation-quality.test.mjs                              # 从仓库根执行
pnpm -C frontApps exec tsx --test ../.test/locale-url-prefix.test.ts

# Open-It（独立 workspace，根目录无快捷键，必须 cd 进 open-it/ 执行）
cd open-it && pnpm check          # 门禁：eslint + prettier + vitest
cd open-it && pnpm check:rust     # cargo fmt + clippy -D warnings（需 MSVC 工具链）
```

⚠️ **脚本分层**：workspace 根只有子集，完整脚本在 app 级（`backend/apps/<app>/`、`frontApps/apps/<app>/`）。老冒烟/测试键（`api:test:all`、`adminBackend:test*`、`fileManagerBackend:test*`）已于 2026-09-04 全部移除，实际跑法只有 `tsx --test` / `node --test`。

---

## 5. 文档/实际不一致（**以实际为准**，2026-09 核实）

| 项 | AGENTS.md / README.md 描述 | 实际状态 |
|----|--------------------------|---------|
| CI 后端 workflow | `backend-deploy.yml` / `frontend-build.yml` | **GitHub Actions 已全部停用**（2026-09-05 起免费额度耗尽，workflow 文件仅遗留参考，勿 re-enable）；现行后端部署 = **webhook 链路**（2026-09-18 起，见 §7） |
| Vercel 输出目录 | `dist/admin` | **`dist`**（`vercel.json` 实测） |
| fileManagerServer | 旧文档描述 SQLite（sql.js）/ 测试目录 `backend/.test/fileManagerServer/unit/` | **整个应用已于 2026-10-27 删除**（前后端目录、脚本、测试、CI job 同步清理）；上述描述均失效 |
| skills 总数 | 20~29 | **35**（`skills/` 子目录实测，2026-10-10，另加 29 个 `.claude/skills/bmad-*`、19 个 `.agents/skills/`、1 个 `.zcode/skills/storyboard-table`） |
| `ctxBody` 位置 | `@behind/utils/src/response.ts` | **`error.ts`**（`index.ts` re-export） |
| `useSearchTableMultiple` | hook 之一 | **已删除**（2026-10-27 实删，零引用死文件；此前 09 月记录「已删除」时文件实际仍在磁盘，见 `.docs/10-27/useSearchTable冗余整治方案.md`） |
| valueCard（储值卡）模块 | `@pkg/core` views/api 之一 | **已整体删除**（2026-10-27，全仓无路由引用的死模块：views/valueCard + api/valueCard + useAction/value-card + multi-select 插件；`packages/config/payment.ts` 的 `ValueCard` 支付枚举**保留**勿动）。同批收敛：`SearchTableConfig` 27 键 → 约 14 键，`lib.ts` 移除 `SearchTable` 默认导出及 `useSearchTableRefresh`/`useSearchTableReload`/`useTableLongText`/`useTableImages`，勿再引用 |
| fileManagerServer 测试位置 | `backend/.test/fileManagerServer/unit/` | 目录已不存在；后端测试全量在 `backend/.test/crossPlatformBackend/`（fixtures/helpers/http/integration/setup/unit 六目录，161 个，2026-12-04 实测）；**根 `.test/` 仅剩 2 个 i18n 门禁**（`i18n-translation-quality.test.mjs` + `locale-url-prefix.test.ts`）——历史记载的根 `.test/frontApps/unit/`、QuarkSaveModal 测试**均已不存在**，新测试按 AGENTS.md §10.1 放对应 `.test/` |
| `.claude/PROJECT_RULES.md` | README 引用 | **已删除**勿找；README 旧 BMAD 引用已清理（BMAD 本体 v6.12.0 已于 09-07 重装，见 §0，两者不矛盾） |
| 测试文件禁散落源码 | AGENTS.md §10.1 | 2026-10-26 实测：全仓源码目录 0 散落测试（含 file-manager，历史遗留 3 个已清） |
| crossPlatformBackend `service/` vs `services/` | 单一目录 | 仅 `service/`（`services/` 遗留目录已删除，2026-09 核实），新增代码一律进 `service/` |

---

## 6. 已废弃 Patterns（不要在新代码中使用）

| 废弃项 | 真实归属 | 替代方案 |
|--------|---------|---------|
| ❌ `v-data-table` / `Vuetify 3` / `--v-theme-*` | file-manager 旧项目 | admin 用 `@pkg/ui`（前缀 `ice-`） |
| ❌ `SuperTable` | file-manager 旧项目 | admin 用 `@pkg/core` 的 `useSearchTable` hook 或手写 `.tsx`（`SearchTable` 默认导出已于 2026-10-27 从 `lib.ts` 移除） |
| ❌ `Express` + `sql.js` / `better-sqlite3` | file-manager 旧项目 | 全栈用 **Koa + Sequelize + MySQL** |
| ⚠️ `successMsg: ''` | admin 全栈 | **分层判断（2026-11-26 修订）**：api 层 `reqToast` 的提示开关用 `{ showSuccess: false }`；`commonDelete` 传 `successMsg: ''` 是其正式静默契约（2026-10-27 删除收敛，api 层已弹、置空防双弹），**保留勿改** |
| ❌ `&__xxx` SCSS 缩写 | admin 全栈 | 完整类名书写 |
| ⚠️ 行内样式（`style` / `:style` / `bodyStyle`） | admin 全栈 | class + scss（AGENTS.md §7.3 零容忍；**唯一例外**：运行时动态值经 CSS 变量注入豁免 `style={{ '--x': 计算值 }}`，见 §7.3 例外条款） |
| ⚠️ `h()` 渲染函数 | admin 全栈 | TSX。**例外（2026-11-26 修订）**：json-render `defineRegistry` 的 h 注入是库契约（pan-crawl / market-watch catalog，2026-11-19 重构先例），非业务手写渲染 |
| ❌ Tailwind / `--tw-*` | admin 全栈 | ICE UI + CSS 变量 + SCSS |
| ❌ `useSearchTable` 用 `customRequest` | admin 全栈 | 统一 `requestURL`；本地/store 数据用官方 `dataSource?: () => any[]` 配置（2026-10-27 新增，`customRequest` 已剥离且无执行分支） |
| ❌ 视图层手写删除 `Modal.confirm` | admin 全栈 | 删除统一 `commonDelete`（@pkg/utils，含高危防线 + reqResolve/envelope 双形态响应兼容）；批量/非删除危险确认用 `useConfirmAction` + `assertBatchLimit`（2026-10-27 收敛，见 `.docs/10-27/Admin列表页增删改封装收敛审查.md`） |
| ❌ `useTableAction` 传 `label`/`key`/`danger:true` | admin 全栈 | 字段契约只有 `title`/`type?: 'danger'`/`icon`/`disabled`/`hidden`（传错字段静默失效：无文字、无红色样式） |
| ❌ 配置读取多级兜底链（env → 文件 → DB 逐级回退） | TMDB loadCreds 初版（2026-09-03 用户叫停） | **单一数据源**：可变配置/凭据一律 `cron_config` 表（KV JSON，`CronConfigRepository.getJson/setJson`），照 `providerConfigService` 先例；不做 env/文件兜底，不脱敏读取 |

---

## 7. 生产部署关键事实

- **生产 API 入口（play 域 DNS-only 直连，2026-12-12 起；Tunnel 已废弃）**：
  `浏览器 → https://play.fight4beauty.com（CF 灰云 A → <SERVER-IP>:443，首尔新机）→ nginx → 127.0.0.1:30033`
- **前端开关**：`frontApps/apps/admin/.env.production` 的 `VITE_APP_BASE_API=https://play.fight4beauty.com`（**当前默认**）
  - 改回 `https://api.fight4beauty.com` = 旧 CF Tunnel 链路——**已废弃**（新机未装 cloudflared，api 域当前 502），勿作为可用回滚
  - 留空 → 走 Vercel `[...path].js` 兜底转发（fallback，30s 超时 + 冷启动）
- **WS 实时推送**：`realtimeClient.ts:27-29` 自动跟随 env 拼 `wss://play.fight4beauty.com/ws/realtime`
- **CF 边缘屏蔽 ICMP**：ping 不通 ≠ 链路不通，必须 HTTP/WS 端到端验证
- **后端部署（2026-09-18 起，2026-12-12 迁至首尔新机）**：push `main` → GitHub webhook → 服务器 `<SERVER-IP>:9000/hooks/deploy-backend`（adnanh/webhook，HMAC 签名校验；旧机 `<SERVER-IP>` 地址已弃用）→ `/opt/projects/frontAndBehind` **git pull**（只读 deploy key）→ 容器内 `pnpm install` → 重启 `admin-prod` 容器 → 自检。日志 `/opt/webhook-hooks/deploy-backend.log`；文档 `.docs/09-18/Webhook部署链路上线.md`、`.docs/服务器信息.md`
- **GitHub Actions 已停用**（`backend-deploy.yml` / `frontend-build.yml` 均 disable，私有仓按分钟计费，勿随意 re-enable；文件保留仅供参考）
- **Vercel**（前端主通道，免费不受 Actions 影响）：`buildCommand: pnpm --filter @pkg/admin adminFront:build`，`outputDirectory: "dist"`（无 root 字段，靠 buildCommand 定位 frontApps），仅 `main` 分支自动部署。**`vercel.json` 有两份**（仓库根 + `frontApps/`，镜像配置），rewrites/headers 改动必须两份同步
- **Cloudflare Pages 双通道（2026-10-30 上线，与 Vercel 互为备份）**：push main → CF 自家 CI 构建（服务器 1.9G 内存跑不动 vite，勿迁 webhook）→ `zandian-d4p.pages.dev` + 自定义域 `zandian.fight4beauty.com`；构建输出目录必须填 `frontApps/apps/admin/dist`（填错产出空部署 1101）；SPA 兜底/缓存规则在 `frontApps/apps/admin/public/_redirects|_headers`；文档 `.docs/10-30/CloudflarePages前端部署上线.md`
- **SEO 双域名收录（2026-11-20 上线）**：`www.fight4beauty.com`（Vercel）与 `zandian.fight4beauty.com`（CF Pages）站点级 SEO 标签按 Host 改写——**改 RULES 必须两处同步**：dev=`frontApps/apps/admin/vite-plugin-seo-host.ts`，生产=仓库根 `functions/_middleware.js`；sitemap/robots 由后端 SeoProtocolController 按域出双快照；资源上架即推 SEO（`SeoCronService`）。文档 `.docs/11-20/SEO双域名推送与收录改造.md`
- **`.env*` 与 `.temp/` 实际入库**（私有仓，用户明确要求全提交）：`.gitignore` 已于 `52203fac`（2026-10-29）移除 `.env*` 排除规则，`git ls-files` 跟踪 23 个 `.env*`（含 example/template 样板，2026-11-13 实测），无需 `git add -f`；`.temp/<脚本名>/` 随任务提交——改动时只提交自己声明的文件

---

## 8. 五块独立工作区

前四块各有 `pnpm-workspace.yaml`，**非统一根 workspace**（Node ≥ 18，pnpm@10.13.1 锁定，MySQL ≥ 8.0）；`game-roguelike/` 为 Unity 工程不吃 pnpm。**优先在各自工作区目录执行命令**。

| 工作区 | 说明 | 关键入口 |
|--------|------|---------|
| `backend/` | 后端 Monorepo | `apps/crossPlatformBackend/` + `packages/`（`@behind/common`、`@behind/utils`、`@zandian/contracts`） |
| `frontApps/` | 前端 Monorepo（admin + code-scope） | `apps/admin/`（端口 3300）；`apps/code-scope/`（Electron 31 + ts-morph，包名 `@pkg/code-scope`） |
| `mini-app/` | Taro 小程序 Monorepo | `apps/admin/`（H5/微信） |
| `open-it/` | **独立桌面产品**（Tauri 2 + Rust core + Vue 3，「任何文件的 3 秒查看器」） | 10 种查看器全真实现；**不适用本仓前端规则**（无 @pkg/ui、自有 `--oi-*` token 体系）；门禁 `pnpm check`（eslint+prettier+vitest）与 `pnpm check:rust`（需 MSVC 工具链），均在 `open-it/` 内执行（根目录无快捷键）；真机验证走 CDP 探针（`.temp/cdp-media-probe/`）；详情 → AGENTS.md §14 |
| `game-roguelike/` | **第五块独立工作区**（Unity 6 LTS + URP + C# 肉鸽游戏） | 不进任何 pnpm workspace、不适用本仓前端规则；Unity Hub 直接打开该目录；质量门禁本地编译 + EditMode 测试；详见 AGENTS.md §14 |

**CodeScope 特殊约定**（根 `codeScope/` 目录是**文档区**，非 workspace）：规格在 `codeScope/docs/`（产品总纲/界面规范/ADR），工作记忆在 `codeScope/项目记忆.md`——引擎每次改动必须在真实开源项目验证（不准只跑单测）、基准项目用 `npm pack` tarball 获取（不 clone GitHub）、修 bug 必须补回归单测。CLI 入口 `codeScope:cli`（`engine/src/cli.ts`）。

`example/` 示例项目**不可修改**；`.temp/` 集中存放临时/运维脚本并已纳入版本管理（按主题子目录组织，每个子目录带 readme.md，见 `temp-scripts` skill）。

根目录其它杂项（非 workspace，勿当工程代码）：`scripts/`（杂项手工脚本）、`RALPH_STATE.md`（Ralph 流程状态文档）、`functions/`（**CF Pages 仓库根 Function**，`_middleware.js` 按 Host 改写 SEO 标签，与 `frontApps/apps/admin/vite-plugin-seo-host.ts` 共用 RULES，改一处两处同步）。`games/`、`rust/` 已删除（2026-10-21 实测不复存在；open-it 的 Rust core 全在 `open-it/` 内，与之无关；Unity 工程在 `game-roguelike/`）。

---

## 9. 快捷索引（一行查询）

| 需求 | 看哪里 |
|------|--------|
| 所有项目规则（最权威） | `AGENTS.md` |
| skill 列表 / 触发词 | `skills/INDEX.md` |
| 项目愿景 / 技术栈 / 路线图 | `README.md` |
| 团队模式 / 后端+前端并行 | BMAD 多 agent 协作 `bmad-help`（`.claude/skills/bmad-*`；原 `superutils-orchestrator` 已不存在） |
| 历史决策 / 实施记录 | `.docs/<历史日期>/` |
| CodeScope 规格 / 工作记忆 | `codeScope/docs/` + `codeScope/项目记忆.md` |
| Open-It 需求 / 设计 / 实施台账 | `.docs/10-23/`（工程化整改见 `.docs/10-26/OpenIt工程化整改需求.md`） |
| 部署链路（webhook 已取代 CI） | `.docs/09-18/Webhook部署链路上线.md`（`.github/workflows/` 已停用仅遗留） |
| 示例项目（不可修改） | `example/` |
| 工具箱需求（109 工具波次计划） | `.docs/09-15/时间计算器与工具箱模块需求.md` |
| C 端多语言（i18n）剩余任务 | `.docs/12-01/C端多语言扫尾剩余任务.md` |
| 样式设计系统（手绘风） | `.docs/style.md` |
| 生产服务器 / 链路现状 | `.docs/服务器信息.md` + MEMORY `MEMORY.md` §服务器与生产链路现状（2026-12-12 起 = 首尔新机 <SERVER-IP>，play 域直连；旧 CF Tunnel + 旧机 <SERVER-IP> 已废弃） |
