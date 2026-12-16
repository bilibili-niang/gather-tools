# AGENTS.md

> 所有 AI 工具/CLI/IDE 的项目入口规则文件。详细规范在 `skills/` 目录。
> **每次任务开始前必读 `skills/INDEX.md`**，匹配当前任务加载对应 skill。

---

## 0. 快速总览

- 仓库分五块独立工作区：`backend/`、`frontApps/`、`mini-app/`、`open-it/`、`game-roguelike/`；优先在对应工作区目录执行命令。
- 每次任务开始先读 `skills/INDEX.md`，再按任务加载对应的 `SKILL.md`。
- 常用命令：`pnpm adminBackend:dev`、`pnpm adminFront:dev`、`pnpm codeScope:dev`。
- 前端业务代码只从 `@pkg/ui` 导入，禁止直接引入 `ant-design-vue`。
- 样式禁止行内样式；写 `.scss/.css` 前先加载 `style-writing` 和 `css-variable-reference`。
- 新测试放 `.test/` 目录，不要散落在源码里。

---

## 1. 测试账号（AI 调试用）

| 账号 | 密码 | 说明 |
|------|------|------|
| `icestone` | 见私有密钥库 | 远程生产库真实管理员账号（isAdmin/roleId=1）；**密码已轮换，禁止明文入库**，需要时向用户索取 |
| `admin` | `123456` | 本地测试账号（管理员） |
| `guest` | `123456` | 本地测试账号（普通用户） |

> 仓库已公开化：生产凭据一律不入库。AI 需用生产管理员账号调试时，向用户索取，勿假定文档中有密码。

本地账号可直接用于调试；生产账号需用户授权后使用。

---

## 2. 项目定位（C 端）

- **面向 C 端消费者**（求职者/最终用户），非企业后台
- **视觉吸引力 > 工程严谨**（C 端用户体验优先于代码完美度）
- 移动端优先，但桌面端不能破
- 动效丰富（hover/transition/animation 0.2~0.3s，**不要突变**）
- 暗色模式一等公民，不能事后补丁
- **禁止套 B 端思维**：避免表格密集/冷灰底/纯键盘操作/功能完整>体验流畅
- 可参考风格：Notion / Linear / Raycast / 飞书 / 微信读书 / 小红书
- **冲突判定**：skill 规范与 C 端体验冲突时，以 C 端体验为准
- **品牌锁定（2026-09-07）**：中文站名 `攒点工具` / 英文代号 `zandian` / 域名 `fight4beauty.com`（子域 `zandian.fight4beauty.com`）；包前缀**保持 `@pkg/*` 不变**。规范全文：`.docs/09-07/攒点工具品牌规范.md`

---

## 3. AI 工作流（必读）

1. **每次任务开始前**：读 `skills/INDEX.md`，根据任务加载对应 `SKILL.md`
2. **无匹配 skill**：必须**先问用户**确认意图，不要自行编造规则
3. **遇到不存在的规则**：先问用户 → 确认后输出新规则 → 继续任务
4. **执行中遇到分歧**：以 AGENTS.md + `skills/` 为权威，AGENTS.md 未覆盖的问用户
5. **加载规则时必须告知**：每次读取 skill 时输出其中文名称

---

## 4. 语言与边界

- 默认**中文**输出
- 仓库包含五块**独立工作区**（前四块各自有 `pnpm-workspace.yaml`，`game-roguelike/` 为 Unity 工程、不吃 pnpm；不是统一根 workspace）：

| 工作区 | 说明 | 入口 |
|--------|------|------|
| `backend/` | Koa 后端 Monorepo | `apps/crossPlatformBackend/src/main.ts`（先 `initDatabase()`） |
| `frontApps/` | Vue 3 前端 Monorepo | `apps/admin/`（Vite，端口 3300） |
| `mini-app/` | Taro 小程序 Monorepo | `apps/admin/`（H5/微信端） |
| `open-it/` | 独立桌面产品（Tauri 2 + Rust core + Vue 3） | 独立 workspace，须在其目录内单独 `pnpm install`（详见 §14） |
| `game-roguelike/` | 独立游戏产品（Unity 6.3 LTS + URP + C#） | 工程根 `game-roguelike/`，Unity Hub 直接打开（详见 §14） |

- **优先在各自工作区目录执行命令**，不要在根目录 `cd` 后执行
- `frontApps/apps/admin` 是 **B+C 混合单应用**：`views/admin/` 是后台管理；C 端消费者页面（`views/landing` 首页 / `views/share` 资源广场·作品·详情 / `views/blog` 博客 / `views/history` 播放历史 / `views/tools` 工具箱）同住此 app，共用一套 @pkg/ui 与主题
- 小程序资源功能在 `packageShare` 分包（square/work/detail 三页，只调 C 端公开接口，后端零改动）

**环境要求**：Node.js >= 18，pnpm@10.13.1（`packageManager` 字段锁定），MySQL >= 8.0（Admin 后端需要）。

---

## 5. 常用命令

### 根目录快捷命令
```bash
pnpm adminBackend:dev        # Admin 后端（Koa，端口 30033，以 .env 实际为准）
pnpm adminFront:dev          # Admin 前端（Vite，端口 3300）
pnpm adminMini:build:h5      # 小程序 H5 构建
pnpm adminMini:build:weapp   # 小程序微信端构建
pnpm codeScope:dev / :build / :typecheck / :test   # CodeScope 代码审查工具（vitest；文档见 codeScope/docs/）
```

### 各工作区内命令（按脚本实际所在层级，2026-09 实测）
```bash
# backend/（工作区根）
pnpm adminBackend:dev / :prod / :start / :build / :lint / :typecheck

# backend/apps/crossPlatformBackend/（建表由启动时 initDatabase() 自动同步，app 级无 db:migrate / db:seed 脚本键）

# frontApps/（工作区根）
pnpm adminFront:dev / :build:prod / :build:test   # build:prod 为 --filter 转发别名

# frontApps/apps/admin（app 级才有）
pnpm adminFront:dev / :build / :build:test / :typecheck / :lint
# lint 自带 --fix，会直接修改文件

# mini-app/apps/admin
pnpm adminMini:dev:h5 / :dev:weapp / :build:h5 / :build:weapp
```

### 运行单个测试文件

```bash
# Admin 后端（Node 内置 test runner + tsx；测试在 backend/.test/crossPlatformBackend/，2026-12-04 实测 161 个）
cd backend/apps/crossPlatformBackend && cross-env NODE_ENV=test dotenv -e .env -- tsx --test ../../.test/crossPlatformBackend/<子目录>/<文件>.test.ts

# CodeScope——vitest（admin 业务当前无单测；工具内核测试用 vitest，tsx --test 跑不了）
pnpm codeScope:test
```

### 访问地址

| 应用 | 地址 |
|------|------|
| Admin 后端 API | http://localhost:30033（`.env` 默认；`.env.development` = 3279） |
| Admin 后端 Swagger | http://localhost:30033/swagger-html |
| Admin 前端（Vite） | http://localhost:3300 |

---

## 6. CI 与部署

- **后端部署（2026-09-18 起，2026-12-12 迁至首尔新机）**：push `main` → GitHub webhook → 服务器 `<SERVER-IP>:9000/hooks/deploy-backend`（adnanh/webhook，HMAC 签名校验；原 `<SERVER-IP>` 旧机地址已弃用）→ 服务器 `/opt/projects/frontAndBehind` **git pull**（只读 deploy key）→ 容器内 `pnpm install` → 重启 `admin-prod` 容器 → 自检。日志：`/opt/webhook-hooks/deploy-backend.log`；文档：`.docs/09-18/Webhook部署链路上线.md`、`.docs/服务器信息.md`
- **GitHub Actions 已停用**（`Backend Deploy`/`Frontend Build` 均 disable，2026-09-05 起 Actions 免费额度耗尽全部失败；私有仓库 Actions 按分钟计费，勿随意 re-enable）。workflow 文件保留在 `.github/workflows/`（已过时，仅供参考）
- **Vercel** 已配置部署（前端，免费，不受 Actions 影响）：`buildCommand: pnpm --filter @pkg/admin adminFront:build`，`outputDirectory: "dist"`（无 root 字段，靠 buildCommand 定位 frontApps）。**vercel.json 有两份**（仓库根 + `frontApps/`，镜像配置、仅 api proxy 细节差异）——rewrites/headers 改动必须两份同步
- **Cloudflare Pages 双通道部署（2026-10-30 上线）**：push main → CF 自家 CI 自动构建（服务器零参与；服务器 1.9G 内存跑不动 vite 构建，勿迁服务器 webhook）→ `zandian-d4p.pages.dev` + 自定义域 `zandian.fight4beauty.com`（CNAME 自动建，与 Vercel 互为备份）。项目 `zandian`（账号 zhonglikaisa@gmail.com，`zandian.pages.dev` 被第三方占用）；构建命令 `cd frontApps && pnpm install --frozen-lockfile && pnpm --filter @pkg/admin adminFront:build`，输出目录 `frontApps/apps/admin/dist`（**填错会产出空部署全站 1101**）；env `NODE_VERSION=20`/`PNPM_VERSION=10.13.1`。SPA 兜底/缓存规则在 `frontApps/apps/admin/public/_redirects|_headers`（Vercel 侧惰性）。文档：`.docs/10-30/CloudflarePages前端部署上线.md`
- **SEO 双域名收录（2026-11-20 上线）**：`www.fight4beauty.com`（Vercel）与 `zandian.fight4beauty.com`（CF Pages）共用同一份构建产物，站点级 SEO 标签（canonical/og:url/og:image/twitter:image）按请求 Host 改写——两套实现共用同一套 RULES，**改一处必须两处同步**：dev = `frontApps/apps/admin/vite-plugin-seo-host.ts`，生产 = 仓库根 `functions/_middleware.js`（CF Pages Function 必须放仓库根，Git 集成自动识别）。sitemap/robots 由后端 SeoProtocolController 按域出双快照，SEO 推送按域分组（robots 已收紧后台前缀）；**资源上架即推 SEO**——后台增改上架动作当天进索引队列（`SeoCronService`）。文档：`.docs/11-20/SEO双域名推送与收录改造.md`
- **`.env*` 与 `.temp/` 实际入库**（私有仓，用户明确要求，勿再默认排除）：`.gitignore` 已于 `52203fac`（2026-10-29）移除 `.env*` 排除规则，`git ls-files` 跟踪的 `.env*` 共 23 个（含 `.env.example`/`.env.template` 样板，2026-11-13 实测），直接提交即可、**无需 `git add -f`**（现仅 `backend/apps/crossPlatformBackend/.env.production` 单条仍被忽略），`.temp/<脚本名>/` 也随任务提交——改动时只提交自己声明过的文件

### 生产 API 入口（play 域 DNS-only 直连，2026-12-12 起；Tunnel 已废弃）

浏览器 → 后端默认走 **`play.fight4beauty.com` DNS-only 灰云直连**，不经 Cloudflare Tunnel、不经 Vercel 函数中转：

```
浏览器 → https://play.fight4beauty.com  (CF 灰云 A 记录 → <SERVER-IP>:443，首尔新机)
       → nginx 反代 (play.conf, /etc/nginx/conf.d/)
       → 127.0.0.1:30033 (admin-prod 容器)
```

- **前端开关**：`frontApps/apps/admin/.env.production` 的 `VITE_APP_BASE_API=https://play.fight4beauty.com`（当前默认）
  - 改回 `https://api.fight4beauty.com` = 恢复 CF Tunnel 链路——**该链路已废弃**（新机未装 cloudflared，api 域当前 502，2026-12-12 实测），勿作为可用回滚
  - 留空 → 走 Vercel `[...path].js` 兜底转发（fallback）
- **WS 实时推送**：`realtimeClient.ts:27-29` 自动跟随 env 拼 `wss://play.fight4beauty.com/ws/realtime`
- **为什么**：Vercel 函数 30s 超时 + 冷启动 + 多一跳；DNS-only 直连新机全程 HTTPS、无函数开销、延迟低
- **ping 不通≠链路不通**：CF 边缘默认屏蔽 ICMP，验链路必须用 HTTP/WS 端到端
- **历史**：`64e8ea7 fix(deploy): route Vercel API through Cloudflare Tunnel`（旧链路，已退役）；DNS-only 直连落地见 `.docs/12-09/API接口DNSOnly真直连落地.md`，新机迁移见 `.docs/服务器信息.md`

---

## 7. 前端核心规则（强约束）

### 7.1 组件三层架构

```
业务代码（apps/） → @pkg/ui（ICE UI，CSS 前缀 ice-） → packages/ant-design-vue/（本地 fork）
```

- ✅ 业务代码**必须从 `@pkg/ui` 导入**：`import { Button, Modal } from '@pkg/ui'`
- ✅ CSS 前缀统一 `ice-`（`BaseApp` 中 `<ConfigProvider prefixCls="ice-">`）
- ⛔ **禁止**直接 `import 'ant-design-vue'`（绕过封装层）
- ⛔ **禁止** `ant-` 前缀
- ⛔ **`packages/ant-design-vue/` 不可删除**（本地 fork 源码，二次封装依赖）
- ⛔ **禁止 `@pkg/x/src/...` 深路径导入**：只从包根导入；缺导出先补该包 `lib.ts`（core/jsf/decoration/resume 包根导出已补齐，2026-10-23 整改清零 30 处深路径）
- ⚠️ `lib.ts` 末尾有 `export * from 'ant-design-vue'` 兜底：未建专属封装的组件 = 裸 antd 透传
- ⚠️ 主题色只走 CSS 变量链路（`colors.ts` ↔ `theme.scss`），`BaseApp` 的 ConfigProvider 不喂 antd token——裸透传组件**不随主题色联动**（露 antd 默认蓝）。凡主题强相关组件必须建封装 + scss 变量覆盖（先例：`components/pagination/`，commit `7bfe288a`；覆盖技巧见 §17.15）

### 7.2 组件抽离

| 级别 | 存放位置 | 抽离阈值 |
|------|---------|---------|
| 基础 UI（无业务） | `frontApps/packages/ui/src/components/` | 2+ 项目使用 |
| 业务通用 | `frontApps/packages/core/src/components/` | 3+ 页面使用 |
| 页面组件 | `apps/xxx/src/views/xxx/components/` | 不抽离 |

### 7.3 样式约束

- **禁止行内样式**（零容忍）：`style="..."` / `:style` / `style={{...}}` / `bodyStyle` / `listStyle` 等
- **行内样式唯一例外（2026-11-26 修订）**：运行时动态值经 CSS 变量注入豁免——`style={{ '--x': 计算值 }}`（进度百分比 / 动画延迟 / 驱动尺寸等 scss 无法承载的数据），静态布局与颜色仍禁止；先例 `search-table/filter.tsx`「props 驱动动态尺寸」、weather/car3d 进度动画
- 统一 `class + scss/less`，样式写在 `index.scss`
- **CSS 变量**：严禁硬编码，禁止 `--tw-*` 或自造变量
- **禁止 `rgba(var(--x), α)` 形态**（透明度无法参与主题推导）——统一写 `color-mix(in srgb, var(--x) N%, transparent)`（2026-10-23 整改先例）
- **禁止跨包 SCSS 互引**：包内样式自包含，主题联动一律走 CSS 变量
- **变量体系选择**：
  - 通用管理后台 → 优先 `--ice-color-*`
  - 手绘涂鸦风格 → 使用 `--doodle-*`（完整设计系统见 `.docs/style.md`）
  - 不确定时 → 先问用户
- **样式开发必须遵循技能**：
  - `style-writing` — 样式书写规范（含手绘涂鸦风指南）
  - `css-variable-reference` — CSS 变量速查（含 `--doodle-*` 变量）
  - 编写任何 `.scss/.css` 文件前，必须加载对应技能（§17.14 实测例外：`var(--ease-out)` 等变量全仓无定义，transition 内禁用）

### 7.4 TSX/JSX

- **支持 TSX** 写法，**禁止** `h()` 函数渲染 DOM
- `.vue` 文件 `<script setup>` 中**不支持 JSX**（vue-jsx 仅对 `.tsx` 生效）
- JSX 配置必须抽到独立 `.tsx` 文件

### 7.5 文件结构

- 单文件 > 1000 行需抽离到 `当前页面/components/XXX/index.tsx`
- 页面私有组件：`components/<PascalName>/index.tsx`

### 7.6 SearchTable 列表接口

- `useSearchTable` 统一使用 `requestURL`，**禁止** `customRequest` 包装 `api.getList()`
- 响应格式：`{ success, data: { records: T[], total, current, size } }`
- 操作列统一 `useTableAction`，按钮 `icon + 文字` 或仅 `icon`，**禁止 emoji**

### 7.7 API 请求

使用 `reqResolve` + `reqToast`（`@pkg/utils/src/requestResponseProcess.ts`）：
```typescript
reqToast({ showSuccess: false, errorMsg: '操作失败' })  // 成功不提示
reqToast({ successMsg: '删除成功', errorMsg: '删除失败' })  // 成功提示
// ❌ 禁止 successMsg: ''（api 层未挂 reqToast 时，空字符串会让 || 继续执行，反而显示响应 msg）
// ✅ 例外：api 层已挂 reqToast 的接口（如 commonDelete 防双弹场景）传 successMsg: ''，
//    与 use-crud-form（2026-10-27 修订）分级③口径一致——置空是为了不双弹
```

### 7.8 页面标题单一数据源（2026-11-18，ESLint 强制）

- **管理后台页面禁止在页面内容里重复渲染菜单标题**：左侧菜单已展示页面标题（来自 `routeMeta.title`），页面内（页头 h2 / SearchTable toolbar 等）再渲染同一标题属冗余，截图审计发现的「条目管理」双标题即此类
- **页面主表格 `useSearchTable` config 禁止传 `title`**——已由 `apps/admin/.eslintrc.cjs` 的 `no-restricted-syntax` 规则强制（`views/**` 下报 error），AI 生成代码时直接不写该字段，不要等 lint 报错
- `title` 仅限**同页多表格区分区块**场景（唯一先例：`views/admin/shareHealth/`「健康度趋势/异常资源」双表格），此类文件加入该规则 overrides 豁免列表
- routeMeta（菜单/文档标题）、页面内表格 title（如有合法豁免）、弹窗 title（`useModal`/`Modal` 的 title 是弹窗语义，不受此约束）三者职责分离，禁止互相复制
- **通用方法论**：发现规范缺失时按「架构防呆（改 API 让错误写法无效）> ESLint 静态拦截 > 文档引导」三层落地，不要只写文档靠 AI 自觉

### 7.9 列表页增删改收敛（2026-10-27 收敛，2026-12-04 核实）

- 删除统一 `commonDelete`（`@pkg/utils` `dataProcessing.tsx`，函数内动态 import @pkg/ui 防 ESM 循环依赖；高危防线 = `maskClosable:false` + 默认焦点落取消，兼容 reqResolve ResponseChain 与原始 envelope 两种响应），视图层**禁手写 `Modal.confirm` 删除**
- 批量/非删除危险确认用 `useConfirmAction` + `assertBatchLimit(ids, 500, verb)`（`apps/admin/src/composables/useConfirmAction.tsx`）——批量操作上限 **500**（原 7 处 message.warning 同构收敛）
- `useTableAction` 字段契约只有 `title` / `type?: 'danger' | 'default'` / `icon` / `disabled` / `hidden` / `description` / `show` / `onClick`——传 `label` / `key` / 裸 `danger: true` **静默失效**（无文字、无红色样式）
- `useSearchTable` 本地/静态数据用 `dataSource?: (filterState?) => any[]`；`customRequest` 已于 2026-10-27 剥离且无执行分支，**禁止再写**（§7.6 的 `requestURL` 口径不变）

### 7.10 多语言（i18n，2026-11-25 起）

- **全站路由已 hash → history**（2026-09-29，commit `f7ec4b36`，SEO 死链根因修复；`@pkg/core` `createWebHistory(import.meta.env.BASE_URL)`）
- C 端三语 `zh-CN`（默认，eager 打包）/ `en-US` / `ja-JP`（动态 import），实例在 `frontApps/apps/admin/src/locales/`（vue-i18n@9 组合式，`app.use(i18n)` 全局注册，与 @pkg/core **共享同一实例**——core 组件内 `useI18n` 直接可用）
- URL 语言前缀 `/:localePrefix(en|ja)?` **单棵路由树不复制路由**（复制会炸出 109 个工具页双份）；`locales/localeUrl.ts` 的 `localeFromPath`/`withLocalePrefix` 负责解析回写，**字符串 redirect 必须转函数式回写前缀**，否则 `/ja/landing` 跳回无前缀（`router/index.ts` 已按此处理，改路由照抄）
- 译文按域拆 JSON（`locales/<语言>/<域>.json`：common/menu/shareAdmin/sharePublic/tools/market/workflow/...）；**新增文案三语同步**，键集合 zh ⊆ en = ja
- 门禁两道（node/ts 内置 runner，非 vitest；路径按 `__dirname` 解析，任意目录可跑）：
  - `node .test/i18n-translation-quality.test.mjs`——en/ja 值与 zh 逐字相同 = 疑似未翻译；**2026-12-04 现状 25 条 FAIL**（ja-JP/tools.json 的 emoji 关键词/国名同形词），非你引入也别误删白名单
  - `pnpm -C frontApps exec tsx --test ../.test/locale-url-prefix.test.ts`——语言前缀解析（须同时兼容 vue-router `route.path` 与含 Vite base 的 `location.pathname`）
- 剩余改造清单：`.docs/12-01/C端多语言扫尾剩余任务.md`；需求：`.docs/11-25/admin多语言需求.md`

---

## 8. 后端核心规则

### 8.1 Admin 后端（crossPlatformBackend）

- Koa 2.x + Sequelize 6 + MySQL，包名 `@pkg/koa-api`
- 路由：`koa-swagger-decorator` 装饰器（**不是** koa-router）
- 入口：`backend/apps/crossPlatformBackend/src/main.ts`（先 `initDatabase()`）
- 分层：`controller/ → service/ → repository/`；`app/index.ts` 链 18 个 `.use()`（2026-10-27 实测；`src/middleware/` 下 7 个中间件单元 + 路由/SPA 回退/404 等）
- **双 Token 机制**：`Authorization`（Basic + JWT）+ `Blade-Auth`（纯 JWT）
- 业务域：27 个域目录（2026-11-12 实测；2026-10-21 增 Workflow，2026-11 增 Market/Llm/Quiz，PlayHistory 为单文件控制器 PlayHistoryController.ts）+ common（2026-10-27 实测共 39 个含 routeConfig 的路由文件；common/ 无路由，提供 ctxBody / commonResponse 公共件）。Share 域 9 个（2026-10-02 现状）：ShareController / ShareItemController（条目管理 10 路由，含删条目/删边）/ ShareExcelImportController / ShareLinkCheckController / ShareFileTreeController / ShareReportController / ShareTagController / ShareHealthController / SeoSitemapController；ShareCategoryController 已随分类退役删除、SharePasscodeRecoveryController 已随提码找回功能下线删除（见下）；另 Workflow（工作流编排，见下）/ Blog（文章+互动，见下）/ PlayHistory（视频播放记录，B 站式继续观看，前端 `views/history`）/ message（消息盒子 userMessage）/ Market（市场情报，见下）/ Quiz（AI 题库 AiQuizController，前端 `views/quiz` + `views/ai-quiz`）/ Llm（LlmProviderController，LLM 供应商）/ PanCrawl（含 SearchProvider）/ Cron / AuthGithub / AuthWeapp / Decorate / FakeApi / Health / Icons / Navigation / Permission / Resume（含 Public / ResumeAi，近期演进见下）/ Role / SeoController / SeoProtocolController / SystemPage / Tool / Upload / User / UserProfile / WeatherForGaode
- **Share 资源已 item 化（2026-09-22，commit `e1568ead`）**：作品↔资源改为「item 多对一关联网盘资源」模型——模型 `schema/share/ShareItem.ts`（uk `(shareId,title,kind,seasonNumber)`，已注册 `config/db`），服务 `service/Share/ItemService/`（`syncShareItems` uk 幂等双写）。C 端首页（landing-summary 独立聚合接口）/作品页/详情读路径已切 `/share/items` 系接口（`/share/works` 仅作旧深链过渡，**新接口勿再基于旧 film/map 边聚合**，TMDB 富化已改写 share_item，`attachShareFilms` 全仓归零）。存量识别回填脚本 `.temp/share-item-backfill/`（readme.md 是状态台账）。item 管理后台已建（2026-09-29 前后）：前端 `views/admin/share/items/`「条目管理」+ `ShareItemController`（含 `DELETE /:id` 删条目、`DELETE /:id/edges/:shareId` 删边——unbindTmdb 镜像行残留问题已具备清理入口）
- **分类体系已退役（2026-09-29，commit `c5f7c735`，breaking）**：ShareCategory schema/repository/service/controller 与前后端分类页全删，**标签体系为唯一分类维度**；Share 表已摘 `categoryId` 列（**生产 DDL 清理待部署验证后单独做**）；CodeReview 判定 category→kind，PanCrawl/AiReview/TmdbIngest/TmdbFollow/ShareResupply/SeoSitemap/ShareExcelImport 全链路已适配
- **数据库时区口径（2026-10-15 固化，commit `eae1b25d`）**：库内 DATETIME 一律存**北京墙钟时间**，业务时间列**禁止做 UTC 换算**（存取两端都不转，存什么读什么）；**前端展示侧已统一北京时间**（2026-10-23，commit `70cadcfe`）：一律用 `@pkg/core/src/utils/date.ts` 的 `formatDate`（UTC+8 偏移实现，与浏览器时区无关；无时区 naive 串按北京墙钟解释），管理后台 13 处页面已接入，新页面展示时间禁止直接用原生 `toLocaleString` 系；详见 `.docs/10-15/数据库时区口径说明.md`
- **博客域（2026-10-13/15 交付）**：`controller/Blog/`（BlogArticleController / BlogInteractionController）+ `schema/blog/`（BlogArticle / BlogArticleTag / BlogComment / BlogTag / BlogUserAction）。作者写接口鉴权是 `jwtMust + roleMust('editor','admin')`（**editor 是 admin 之外第二个业务角色**，归属校验收敛在 Service）；前端 `views/blog/`（detail/edit/manage），编辑器 Tiptap v3（`@tiptap/*` 3.32 + tiptap-markdown），渲染消毒统一走 `@pkg/markdown`（内含 DOMPurify）；评论/点赞互动体系已对齐掘金改造（`.docs/10-15/博客功能对齐掘金改造需求.md`）
- **市场情报域（Market，2026-11 交付）**：`controller/Market/`（MarketController，路由 `/market/quote/daily`、`/market/quote/sources`、`/market/news`、`/market/outlook`、`/market/hit-stats` 等）+ `schema/market/`；前端 `views/market/`「市场情报」（events 事件时间轴 / news / outlook / quotes / symbols / watch / settings 子页）。ECharts 一律走 `views/market/chartTheme.ts` 统一适配（读 CSS 变量色板 + theme-change 监听 + ResizeObserver 容器重排 + 热力图全年 range 防巨型格子），新图表**禁止自起 echarts.init**；事件时间轴 Tag 色只能用 antd 合法状态预设（success/processing/error/default/warning——`color='danger'` 非预设会渲染成透明底白字不可见，利好=error/利空=success 是 A 股红涨绿跌习惯，用户确认不改）；标的标签色用 djb2 hash 12 色相板（避开红绿语义区，42% 亮度双主题）
- **Resume 域近期演进（2026-11 上旬，commit `68fc13a9`/`79f1503a`/`f25d8db3`）**：编辑器本地草稿（防抖落稿+意外关闭可恢复）、站内路由脏守卫（未保存修改离开弹确认）、保存产出真实缩略图（首页卡片展示文档缩影）；前端主体在 `frontApps/packages/resume/`（`views/resume/create|home|list`）
- **定时任务体系**（`src/cron/`，2026-09-15 服务端化后格局）：scheduler 为 setTimeout 驱动 + DB 状态落库，服务重启自动恢复调度。**新增任务类型三步**：`cron/jobs/` 下建 `xxx.job.ts` 继承 `BaseJob` → `jobs/index.ts` 的 `jobRegistry` 注册 →（内置任务）`cron/index.ts` 的 `BUILTIN_JOB_SEEDS` 补 seed。`GET /api/cron/job-types` 自动返回 configSchema 供前端定时任务表单动态渲染（`views/admin/cron/components/JobForm/cronUtils.ts`）。现有 20 类 job（`jobs/index.ts` 的 `jobRegistry` 全量，2026-12-04 实测；内置种子 22 条/19 个独立 type 见 `cron/index.ts` 的 `BUILTIN_JOB_SEEDS`——workflowTrigger 占 4 条按工作流分列、seoPush 无独立种子已由 workflowTrigger 接管）：panCrawl / dataClean / shareMaintain / shareHealth / alertCheck / resupply / tvFollow / aiReview（LLM 资源审查，`service/Share/AiReviewService/`）/ tmdbIngest（TMDB 片单批量收录，`service/PanCrawl/TmdbIngestService.ts`）/ itemAutoMatch（条目自动匹配）/ metaEnrich（多源刮削）/ treeRefresh（文件树刷新）/ contentDedup / mailReport / quarkKeepAlive / quarkDirectUrlWarm / telegramChannel（TG 频道监听）/ seoPush / workflowTrigger（工作流定时触发）/ marketOutlookBackfill（市场展望回填）。**调度已全面切换工作流触发（2026-10-22，切换批次 1~3）**：19 类任务 1:1 复刻为 16 个工作流定义、由 `workflowTrigger` 拉动，原独立 cron 调度任务已停用；job 与工作流节点都只是薄封装，**业务实现一律写 service 层双方复用**（commit `9b0caace`）；前端任务表单 workflowTrigger 类型支持手动 id / 工作流定义下拉双来源（懒加载+停用禁选，commit `30516d7c`）
- **工作流编排域（2026-10-19~21 交付）**：LLM 低代码编排平台。后端 `controller/Workflow/`（WorkflowController + WorkflowTemplateController 邮件模板库）+ `service/Workflow/`（RunEngine 引擎 + `nodeRegistry.ts` 的 `NODE_EXECUTORS` 注册 55+ 节点，`nodes/` 一节点一文件；唯一扩展点 = 加执行器文件 + `NODE_EXECUTORS` 一行，画布物料栏 / node-types 接口 / 引擎分发自动跟随）+ `schema/workflow/` 四模型（WorkflowDefinition / WorkflowRun / WorkflowRunStep / WorkflowEmailTemplate，须注册 `config/db`）。触发三途径：页面手动 run、`workflowTrigger` cron job（running 未结束互斥跳过）、`POST /workflow/hook/:token` 免登录 webhook（token 即凭证，§17.6 例外）。运行秒回 runId、进度走 WS `workflow:run:<runId>`；引擎特性：skipWhen 前置条件（任一节点引用为真即跳过）、subflow 子工作流（嵌套 >3 防环）、fan-out 一输出多下游、forEach 循环体 item/index 插值（循环体子步骤引用挂 step.id 快照）、失败自动投站内信（`wf-run:` 前缀可展开明细）。LLM 节点走 glm 通道与 aiReview 共用（AI_REVIEW_GLM_KEY）。前端 `views/workflow/`（list / edit 画布 / runs / run-detail / templates + `useWorkflowRun` 实时续播），顶级 `/workflow`「工作流编排」二级菜单。**2026-10-22 起全量定时任务已由工作流接管**（迁移时点 19 类 job 1:1 复刻为 16 个工作流定义，粗粒度节点被细节节点取代——dataClean/seoPush 各拆多节点，现 20 类见上条定时任务体系）。文档：`.docs/10-19/LLM编排工作流低代码平台需求.md`、`.docs/10-20/工作流自动化扩展需求.md`
- **运行日志双写**：全级别日志写 `app_log` 表（`log4js` + `config/dbAppender.ts`，`dataClean.job` 定期清理）——后端行为排查除控制台外必查该表
- **可变配置/凭据单一数据源**：一律存 `cron_config` 表（KV JSON，`CronConfigRepository.getJson/setJson`，照 `providerConfigService` 先例）；**禁止** env → 文件 → DB 多级兜底链（2026-09-03 用户叫停）
- 测试现状（2026-12-04 实测）：后端测试全量在 `backend/.test/crossPlatformBackend/`（fixtures/helpers/http/integration/setup/unit 六目录，161 个 *.test.ts，tsx --test）；仓库根 `.test/` 有 2 个 i18n 门禁（见 §7.10）；新测试按 §10.1 放 `.test/`
- **数据库迁移治理（2026-12-06 执行器上线，2026-12-10 加固）**：结构变更一律走 `src/migrations/` 手写迁移 + `manifest.ts` 登记（`legacy:false`，**新增禁止再标 legacy**）；`sequelize.sync()` 只建缺失表/索引、不用 `alter:true`。启动时序 `runMigrations(pre) → sync → runMigrations(post) → 孤儿表清理 → 基础数据`，`schema_migrations` 必须在 `dropUnregisteredTables()` keepList。命令：`pnpm adminBackend:migrate` / `:status` / `-- --dry-run` / `-- --down <name>`（生产须 `--allow-prod`）。
  - **已发布迁移冻结**：`src/migrations/frozen-checksums.ts` 固化全部已登记迁移的 sha256，`frozen-baseline.test.ts` 校验磁盘文件 checksum 必须等于基线——**改已发布迁移（含格式化）提交前必红灯**；结构变更只能新增迁移文件 + 登记基线。历史 20 条 legacy 迁移只登记不重放（`2026-07-17-001` 直接 createTable，重放会炸存量库）。
  - **checksum 失配处置 SOP**：①先判环境——`adminBackend:dev` 连 `.env.development`（**共享 dev 库 = 首尔新机 `<SERVER-IP>:23303`，2026-12-12 起；旧机 `<SERVER-IP>` 已弃用**），migrate CLI 默认连 `.env`（本地 3306），刷新必须显式指定正确 env；②`migrate:status` 查 appliedAt/checksum；③逐项核对实际 schema 与迁移 DDL 是否一致（`SHOW INDEX` 查索引，`information_schema.STATISTICS` 在此库会漏报）；④DDL 全落地 + 记录早于文件提交 = 草稿补档（无害），DDL 未落地 = 真没跑完（禁止刷新，新增迁移补齐或回滚重跑）；⑤受控刷新 `NODE_ENV=development npx dotenv -e .env.development -- npx tsx ./src/migrations/cli.ts --refresh-checksum`（runner 会打印旧→新审计轨迹）；⑥跑 `.temp/db-migration-audit/verify-bootstrap.mts` 确认自检通过、二次刷新无新变更。
  - 已执行迁移禁止改内容（runner 校验 checksum，变更即启动失败）；`@zandian/contracts`/`@behind/utils` 改动后须 `npm run build`（后端 tsconfig paths 指 dist/*.d.ts）。详见 `.docs/12-06/本地库Schema迁移专项方案.md`、`.docs/12-10/迁移checksum防复发工程化方案.md`。

### 8.2 文件管理后端（fileManagerServer）— 已删除

> 2026-10-27 随项目整体移除：前后端目录、根/工作区脚本、测试目录（`.test/frontApps/file-manager/`）、CI job 同步清理；其 MySQL 库（`FM_DB_*`）未随代码删除。历史实现溯 git 历史。
>
> ⚠️ 本地磁盘残留（2026-11-10 实测修正）：`backend/apps/fileManagerServer/`（仅剩 dist/src/tools）与 `frontApps/apps/file-manager/`（dist/node_modules/release 等）目录仍在磁盘上，**均非活代码**。git 跟踪状态：前者 0 跟踪；后者仅 3 个 .env 配置文件入库（`.env.production` / `.env.production.example` / `server/.env`，符合 .env 入库惯例，勿动），其余目录未跟踪。未经用户确认不要主动读写或删除。

### 8.3 响应契约

统一 `{ code, success, msg, data }`，列表接口 `data` 必须含 `records/total/current/size`。
详见 `skills/backend-response-contract/SKILL.md`。
**类型真源（2026-11-19 P0 起）**：`@zandian/contracts` `response.ts`（`ResponseData`/`PaginationData` 5 字段净版/`RequestPagination`）——前端 admin/core 已 re-export 该真源，**禁止**再手写含 MyBatis 冗余字段（countId/maxLimit/optimizeCountSql/searchCount/orders）的分页类型。

### 8.4 分页字段口径（2026-11-19 修订）

后端早已全量统一 `current/size` 口径（请求与响应一致），历史「`total/page/pageSize` ↔ `records/total/current/size` 映射」条目已删除——新代码直接用 `current/size`，不要再写 page/pageSize 入参或映射层。兼容性兜底读取（`q.current || q.page`）仅存量保留。

---

## 9. 公共包

### backend/packages
- `@behind/common`：路径、分页、文件 IO、环境工具
- `@behind/utils`：全局错误处理等工具
- 业务语义代码（qrcode/countdown/mock）**禁止**进入通用包，**禁止**循环依赖

### frontApps/packages
- `@pkg/core`：useSearchTable / useTableAction / useModal / 路由注册 / 权限指令
- `@pkg/ui`：ICE UI 组件库（CSS 前缀 `ice-`）
- `@pkg/styles` / `@pkg/config` / `@pkg/utils`：样式/配置/工具
- `@pkg/jsf` / `@pkg/resume` / `@pkg/debug` / `@pkg/file-utils` / `@pkg/decoration` / `@pkg/markdown`

### mini-app/packages
- `@pkg/core` / `@pkg/ui` / `@pkg/styles` / `@pkg/utils` / `@pkg/config` / `@pkg/deck` / `@pkg/survey` / `@pkg/shared`

---

## 10. 开发调试约定

### 10.1 测试文件

- **所有测试文件必须放在 `.test/` 目录**，禁止散落在源码目录
- 目录结构：`.test/<工作区或模块>/<测试类型>/`
- 例：`backend/.test/crossPlatformBackend/http/auth-github.test.ts`
- ⚠️ 现状（2026-12-04 实测）：后端测试全量在 `backend/.test/crossPlatformBackend/`（fixtures/helpers/http/integration/setup/unit 六目录，161 个 *.test.ts，tsx --test）；仓库根 `.test/` 现有 **2 个 i18n 门禁**（非 vitest，`i18n-translation-quality.test.mjs` + `locale-url-prefix.test.ts`，运行法与现状见 §7.10）——历史记载的根级后端测试与 frontApps QuarkSaveModal 测试均已不在；前端仅 code-scope 自带测试（`frontApps/apps/code-scope/engine/tests/` + `.test/security/`，共 9 个）；admin 业务测试待补；新测试一律按上述规范新建 `.test/`

### 10.2 调试输出

运行时行为异常/复杂 bug 可临时用 `console.log` / `logger.info` 或写日志文件。
**排查完成后必须移除调试代码**，不要提交到仓库。

---

## 11. 文档产出约定

- 文档放项目根：`.docs/<月>-<日>/`（如 `.docs/05-30/`）
- 文件名中文，**禁止**空格/下划线/括号
- **必须**用对应模板，详见 `skills/docs-convention/SKILL.md`
- **`.docs/README.md` 索引由脚本自动生成，禁止手工登记**：新增/改名/删除 `.docs/` 下任何 md 后，必须运行 `node scripts/gen-docs-index.mjs` 重建索引（零依赖；`--check` 只校验不过时则退出码 1）。理由：AI 写文档不会记得手工登记，2026-11-20~12-15 曾漏登 107 篇；遵循 §7 末「架构防呆 > 静态拦截 > 文档引导」——脚本是防呆，约定是触发器，二者缺一不可。

---

## 12. Skills 体系

**本项目所有 AI 编码/审查/调试指引存放于 `skills/` 目录**。每次任务前读 `skills/INDEX.md` 找到对应 skill 并加载 `SKILL.md`。

### 最常用 Skills

| Skill | 触发场景                                                                                                                                          |
|-------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| `docs-convention` | 写/改 .docs/ 文档                                                                                                                                 |
| `requirement-writing` | 写需求/PRD                                                                                                                                       |
| `requirement-review` | 审查需求                                                                                                                                          |
| `implementation-guide` | 编码前强制流程                                                                                                                                       |
| `vue-component-dev` | 创建/抽离 .tsx 组件                                                                                                                                 |
| `style-writing` / `css-variable-reference` | 样式规范（含手绘涂鸦风） / 查 CSS 变量（含 `--doodle-*`）                                                                                                       |
| `use-search-table-modal` | 列表查询 + 弹层（页面主表格禁传 title，§7.8）                                                                                                                                     |
| `use-crud-form` | useCrud + SchemaForm + toolbar + 操作列                                                                                                          |
| `backend-response-contract` | API 响应格式                                                                                                                                      |
| `backend-dto-dev` | 后端 DTO 定义与验证                                                                                                                                  |
| `backend-controller-dev` / `backend-service-dev` | 后端 Controller / Service                                                                                                                       |
| `backend-swagger-doc` | Swagger 接口文档                                                                                                                                  |
| `component-extract` | 决定是否抽公共组件                                                                                                                                     |
| `package-development` | 建包/修改 @pkg                                                                                                                                    |
| `code-review-checklist` / `commit-message` | 提交前自检 / 生成 commit 信息                                                                                                                          |
| `bug-investigation` / `systematic-debugging` | 复杂 bug 调查 / 系统化调试                                                                                                                             |
| `ui-style-guide` | 板报/画报风格 UI 约束                                                                                                                                 |
| `stylized-card-interaction` | 风格化卡片主题色、hover 背景、内容切换与过渡动画                                                                                                                   |
| `sql-optimizer` | MySQL 查询优化                                                                                                                                    |
| `api-tester` | REST 端点测试                                                                                                                                     |
| `monorepo-manager` | pnpm workspace 依赖管理                                                                                                                           |
| `security-audit` | 代码安全扫描、OWASP 审查、依赖 CVE 检查                                                                                                                     |
| `ide-compatibility` | AI 工具/平台问题                                                                                                                                    |
| `temp-scripts` | 临时脚本存放规范（必须放 `.temp/<脚本语义化名称>` 目录下,且也是要提交的,每个脚本单独的目录下要写readme.md,说清楚该脚本是干什么的,且要根据代码实时更新）                                                      |
| `ai-development-requirement` | AI 辅助需求开发                                                                                                                                     |
| `component-development-guide` | 组件开发最佳实践                                                                                                                                      |
| `page-design` | 页面设计/改版（"页面丑"/"交互不合理"/"重构页面"时触发）                                                                                                              |
| `frontend-design` | 视觉设计创作（Anthropic 官方技能，与 page-design 配合使用）                                                                                                     |
| `share-resource-actions` | 资源页接入管理员操作按钮组 / 扩展 share 域 WS 异步任务 |
| `xiaohei` | Ian 小黑风格中文正文配图 |
| `ace-taffy` | 永雏塔菲人格文案（非开发类） |
| BMAD 系列（`.claude/skills/bmad-*`，29 个） | BMAD-METHOD v6.12.0 多 agent 协作框架（brainstorming/PRD/arch/sprint/build 等），入口 `bmad-help`。**与本项目开发 skill 并存，互不替代**——开发规范走本项目 `skills/`，方法论走 BMAD |

---

## 13. 环境变量

| 文件 | 必需 | 关键变量 |
|------|------|---------|
| `backend/apps/crossPlatformBackend/.env` | 是 | `PORT`、`DATABASE_*`、`ADMIN_USER_*`、`WEAPP_*`、`AI_REVIEW_*`（LLM 资源审查：`PROVIDER`=stepfun/litellm/m3 适配器注册表（llmClient 每次调用动态解析，改 env 免重启，未知标识符 fail fast）；stepfun=外网订阅端点 / litellm、m3=公司内网网关；**dev 环境默认 m3**（内网 MiniMax-M3 免费，`AI_REVIEW_MODEL` 已删——m3 锁定模型无需配置），生产保持 stepfun；`STEPFUN_KEY` 内置） |
| `frontApps/apps/admin/.env` | 可选 | `VITE_APP_NAME`、`VITE_APP_PROXY_TARGET`、`VITE_TENCENT_MAP_KEY` |
| `mini-app/apps/admin/.env` | 可选 | `TARO_APP_REQUEST_PROXY_TARGET` |

---

## 14. 其他注意事项

- `_bmad/`：BMAD-METHOD 框架源目录（配合 §12 的 `.claude/skills/bmad-*` 29 个技能使用）；`_bmad-output/`：BMAD 方法论的文档输出目录
- `opencode.jsonc`：OpenCode AI 工具配置（chrome-devtools MCP），与 CLAUDE.md 同属 AI 工具入口文件
- `.zcode/`：ZCode 工具目录——`plans/` 存会话计划文件，`skills/` 存项目级技能（当前仅 `storyboard-table` 一个，历史通用技能已全量清理，2026-11-09 实测），`workflows/` 存动态工作流定义
- `.agents/`：`skills/` 存 Anthropic 官方通用技能（skill-creator / frontend-design / docx / pptx / xlsx 等）；注意与根 `skills/`（项目自有开发规范）区分，**项目规范以根 `skills/` 为准**
- `RALPH_STATE.md`：Ralph 迭代工作流的状态文件（当前为模板态）；仅执行 Ralph 流程任务时才需读写更新，普通任务忽略
- `codeScope/` + `frontApps/apps/code-scope/`（`@pkg/code-scope`）：CodeScope 代码审查工具，独立于 admin 业务域；文档在 `codeScope/docs/`，经验记录在 `codeScope/项目记忆.md`，测试用 vitest（`pnpm codeScope:test`）
- `open-it/`：**独立桌面产品**（Tauri 2 + Rust core + Vue 3，「任何文件的 3 秒查看器」）——**第四块独立 workspace**：open-it/ 内有独立 `pnpm-workspace.yaml` + `pnpm-lock.yaml`，开发前必须在该目录单独 `pnpm install`；不适用本仓 §7 前端规则（无 @pkg/ui、无 antd，自有 `--oi-*` token 体系与 eslint flat config）。门禁：`pnpm check`（eslint + prettier + vitest）与 `pnpm check:rust`（cargo fmt + clippy -D warnings，需 MSVC 工具链）；10 种查看器全真实现（text/markdown/csv/word/xmind/pdf/image/media/model/hex），铁律：只读 / 秒开 / 永不弹「无法打开」。真机验证走 CDP 探针（`.temp/cdp-media-probe/`，启动 env `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`）。公司网络装 Rust/NSIS 的镜像与磁盘布置见 `.docs/10-26/OpenIt工程化整改需求.md` 环境记录；需求与设计文档在 `.docs/10-23/`，实施台账在其文档索引
- `game-roguelike/`：**第五块独立工作区**（Unity 6 LTS + URP + C# 风格化 3D 俯视角肉鸽游戏，单人 + AI 协作）——不进任何 pnpm workspace，不适用根 §7 前端规则（无 @pkg/ui、无 antd）；工程根即该目录，Unity Hub 直接打开 `game-roguelike/`；设计文档在 `game-roguelike/docs/风格化3D俯视角肉鸽游戏阶段开发文档细化版.md`（v0.5，工程化规范见其 §2.7，集成待办见其 §12）；质量门禁自闭环（本地编译 + EditMode 测试，不搭云 CI），不纳入本仓 lint/typecheck/vitest
- `scripts/`：零散临时脚本（中文命名），非常驻工程代码
- `CLAUDE.md`：仅是权威指针文件，指向本文件 + `skills/INDEX.md`，两者冲突时以本文件为准
- `example/` 目录为示例/参考项目，**不可修改**，非当前交付重点，未经用户确认不要主动重构或删除（`games/`、`rust/` 已删除，2026-10-21 实测不复存在）
- 后端部署走 webhook 链路（见 §6）；`.github/workflows/` 下 `backend-deploy.yml` / `frontend-build.yml` 已停用仅遗留参考（原 `deployee/` 目录已删除）
- 项目用 pnpm workspace，**不用** npm/yarn；根 `package.json` 的 `packageManager: pnpm@10.13.1` 锁定版本
- `.gitignore` 排除了 `superutils.db`、上传目录、`node_modules/`、`dist/` 等（`.env*` 排除规则已随 `52203fac` 移除，`.env*` 正常入库，见 §6）

---

## 15. AI 执行偏好

- 完成代码修改后，默认不主动运行构建命令或代码构建验证；除非用户明确要求。
- 默认不执行 TypeScript 类型检查（包括 `typecheck`、`vue-tsc`、`tsc`）；除非用户明确要求。
- 类型检查基线：admin 前端 vue-tsc 已**清零**（2026-11-11 治理完成：531（--noEmit 口径，2026-10-23 审查实测）→ 251（--build 口径）→ 0，源头修复包括 jsf WidgetComponentDefine 放宽、UseModalOptions/UiModalFuncProps/TableAction 补字段、TMap 声明包进 declare global、@zandian/contracts link 指向 backend/packages/contracts）——**任何改动不得引入新的 vue-tsc 错误**，跑 `pnpm adminFront:typecheck` 应保持 0。
- 可进行静态检查、差异检查和必要的文件级校验，并如实报告未执行的构建验证。
- **前端改动默认自己开浏览器自测**（用户明确要求）：dev 起页面点到修复为止，不接受"改完即交付"；TSX/SCSS 静态检查只兜底。实操坑：Vue 上程序化点击用 `el.click()`（dispatchEvent 不触发 onClick）；浏览器自动化 goto 同源 URL 不重渲染须 reload（路由 2026-09-29 已 hash → history，`f7ec4b36`，见 §7.10）；vite HMR 中途重置状态先 reload 再操作
- **禁止兜底逻辑（2026-09-30 用户铁律，连说三遍）**：任何业务逻辑**不做兜底/防御性分支**——数据契约要么完整有效要么整体无效（整体无效走正常主路径），禁止对缺失字段补默认值、禁止同一功能写「主路径+兜底路径」双实现、禁止 try/catch 吞错走备选。1 就是 1。契约版本变更用 key/版本号切换（旧数据自然失效），不写格式兼容代码
- **跨链路共享概念单一真源（2026-12-07 用户确认，两次生产事故倒逼的元规则）**：身份判定、标题清洗、状态枚举、分页/时间口径等「同一个概念」，全仓库只允许一个权威实现。动这类逻辑前必须先全仓 Grep 定位现有真源并复用，**禁止复制一份相似实现**——两套口径必然在某个写路径上分叉，而分叉点往往是唯一能写终态（notFound / 双卡）的入口，最终只能靠生产事故暴露（12-07 双卡 = `e:`/`t:` 双身份命名空间；未识别 = `cleanTitle`/`cleanName` 双清洗口径致 24,372 条锁死）。**编码阶段三道闸**：① 识别——动「归一/清洗/判定/格式化」类函数前先搜同类实现，确认真源；② 委托——调用方一律 import 真源，需扩展就在真源文件加导出，禁止内联重写；③ 哨兵——已登记真源配 parity 测试防回潮（参照 `constants-enum-parity.test.ts` 34 条）。事故复盘若根因是双实现，必须把真源路径登记回本节。**现有登记**：`@zandian/contracts/response.ts`（响应/分页）、`@behind/common:normalizePositiveInt`（分页规范化）、`itemGroupKey.ts`（作品身份）、`cleanTitle.ts:cleanSearchQuery`（标题清洗）、`cron_config` 表（可变配置）、`date.ts:formatDate`（北京时间展示）、`TmdbMetaService:hasEffectiveSearchSignal`（守卫层查询词有效性，2026-12-08 A 类垃圾变体错配倒逼，空串/泛词变体必须在此拒绝而非放行）、`recoverableNotFound.ts:RESOURCE_PACKAGE/analyzeBlindspot`（谓词层非影视资源 + 无噪声盲区判定，2026-12-08 B 类错配倒逼，重刮筛选只走此真源勿内联重写）。
- **验证必须同数据源（2026-12-08 两次事故教训）**：评估识别/匹配修复效果时，离线复刻必须走与生产**完全相同**的数据源链路（含缓存层、守卫层、选优层），禁止用 `meta-search` 实时接口替代真实 `tmdbGet + tmdb_meta_cache + guardFirstHitByTitle` —— 12-08 盲区离线命中 77% vs 真实 enrich 正确率 12.5%，差 6 倍即因数据源不同；12-07 verify-19-real 同类教训。结论以真实链路实证为准，复刻仅作参考。

---

## 16. 登录密码加密流程（重要）

> 前端登录**禁止**对密码做 md5 加密，必须发送**明文**给后端。

- 后端 `/api/user/login` 接收明文密码，根据数据库存储格式自动校验：
  - **bcrypt**（`$2...` 开头）→ `bcrypt.compare(明文, hash)`
  - **md5**（32 位十六进制）→ `md5(明文) === hash`
- 远程生产数据库当前仅有 `icestone` 一个用户，密码为 md5 格式。
- 本地测试账号：`admin` / `123456`、`guest` / `123456`（§0）。
- 历史注意：commit `df70d07` 曾误删前端 `md5` 加密，经核实后端已改为统一接收明文，**该删除是正确的**，不要恢复前端 md5。

### 16.1 GitHub OAuth 登录/绑定（2026-10-28 上线）

- 流程：登录弹窗按钮 → `GET /api/auth/github`（302 GitHub）→ 回调 `GET /api/auth/github/callback` → 后端换 token 拉用户 → 302 前端带一次性 `github_ticket` → `GET /api/auth/github/exchange` 换 token+userInfo → `setAuth`。绑定走账号设置页，成功回跳带 `github_bind=ok`（**绑定回跳发起页而非首页**，错误走 `github_error` 参数，commit `58c7dd8b`/`aa0b2662`）。
- **配置单一数据源**：`cron_config` 表 key `github_oauth`（clientId/clientSecret/frontendBase）；未配置时 config 接口返回 `enabled: false`，前端按钮提示未开放。**state/ticket 存后端进程内存**——授权入口、config 探测、exchange 必须与 GitHub 回调落在**同一后端实例**：本地开发经 `GITHUB_OAUTH_BASE`（`VITE_GITHUB_OAUTH_BASE`，dev 固定生产后端）直连，勿打本地后端。
- 生产坑（实测）：服务器出站 `github.com:443` 被墙，exchange 走 **IP 直连 + SNI**（官方 IP 顺序尝试）；`api.github.com` 拉用户不受影响。
- 前端落点：`composables/useGithubCallback.ts`（根组件 setup 顶层消费，任何页面落地都能处理）；清 URL 参数须等 `router.isReady()` 且用 `currentRoute.path`（base 部署下 `window.location.pathname` 含 base 前缀会 404）。管理后台账号管理页展示登录渠道并支持管理员解绑（commit `fe5e3f1d`）。

---

## 17. 实战代码模式（从真实代码提炼，2026-09-09 补全，2026-09-14 增补 §17.15，2026-09-22 增补 §17.16~17.20，2026-09-29 §17.19 对齐 item 化，2026-10-17 增补博客/播放/时区口径至 §8.1，2026-10-23 增补展示列/样式禁令/深路径/vue-tsc 基线，2026-10-24 §17.3 增动态展示列，2026-11-12 §8.1 补 Market/Resume 域与 AuthGithub/Llm/Quiz 枚举）

> 以下均来自项目实际代码（非理论规范），是 AGENTS.md 前述章节未覆盖的关键技巧。

### 17.1 页面路由元数据（routeMeta 导出模式）

每个页面文件**在同文件里导出 `routeMeta`**，路由系统（`router/auto.ts`）自动收集，不写集中式路由表：

```tsx
// frontApps/apps/admin/src/views/<模块>/<页面>/index.tsx
import type { RouteMeta } from '@/router/routeMeta'

export const routeMeta: RouteMeta = {
  title: '分享管理',
  icon: 'List',
  order: 1,
  requiresAuth: true,
  permission: 'share:manage'   // 缺省视为公开页面
}
```

常用字段：`hideInMenu` / `hideInProd`（生产隐藏，父级 true 子路由跟随）/ `keepAlive` / `purePage`（仅渲染 RouterView）/ SEO 三件套（`description` / `keywords` / `noindex`）。

### 17.2 异步批量任务 + WS 进度推送模式（重点套路）

耗时批量操作（链接检测 / TMDB 匹配 / 提码找回）统一走「HTTP 秒回 jobId → WS 逐条推进度」：

1. HTTP 接口只返回 `{ jobId, total }` 立即返回，**不做长阻塞**
2. 前端 `realtimeClient.subscribe('share:<task>:<jobId>:progress' | ':finished', handler)` 收进度
3. 必须配**安全超时**：`setTimeout(total * 单条估时 + 30~60s 缓冲)`，超时则解除前端占用并提示"已转入后台继续执行"（服务端任务继续跑完写库，结果刷新列表可见）
4. `message.loading({ key, duration: 0 })` 用固定 key 复用同一 toast；结束 `message.destroy(key)` 或 `message.success({ key, ... })`
5. 模块级 `xxxActive` 标志防并发重入；`onBeforeUnmount` 里 teardown 退订（WS 事件总线**无重放**，断线期间事件会丢）
6. 完成后调 `refresh()` 刷新列表

参考实现：`frontApps/apps/admin/src/views/admin/share/list/index.tsx`（三个任务镜像同构）。

### 17.3 useSearchTable 多选批量操作技巧

`SearchTable` 把 `config.table` 展开成 nativeProps 直传 AntTable，多选要这样写：

- `table: () => ({ rowSelection: makeRowSelection(), columns: [...] })` — **table 必须是函数式**（每次渲染生成纯对象），`rowSelection.selectedRowKeys` 引用外部 `ref`，选中态才响应更新
- 第二参传插槽：`useSearchTable(config, { toolbar: renderToolbar })` — toolbar 也要**渲染函数**，且 `_Table` 函数组件不吃 `v-slots`，只透传第二参 slots
- `onInterceptRequest` 转换参数：空字符串/`null` → `undefined`，数字枚举要 `Number()` 显式转换（避免后端收到 `'0'` 字符串误判）
- 操作列 `customRender` 里调 `useTableAction({ list: [...] })`，按 `record` 状态条件展开按钮数组
- 动态展示列（2026-10-22，commit `44ff0518`）：`config.columnSettings` 开启后表头「共 N 条」前出「展示列」下拉多选，勾选按 `config.key` 持久化 localStorage（键 `st-columns:<key>`，新增列默认可见/删列自清理，fixed 操作列禁隐藏且至少保留一列）
- 动态展示列：`config.columnSettings` 开启后表头「共 N 条」前出「展示列」下拉多选，按 `config.key` 持久化 localStorage（`st-columns:<key>` 存隐藏键：新增列默认可见/删列自清理；fixed 操作列禁隐藏、至少留一列、可重置；2026-10-22 commit `44ff0518`，试点 admin-share-list）

### 17.4 后端请求参数规范化

Controller 收到的 query 全是字符串，**统一用 `@behind/common` 的 `normalizePositiveInt`**（2026-11-19 修订：此前惯例是各 controller 重复定义 `normalizePage` 小工具，全库已有 9 份逐字拷贝，禁止再新增拷贝）：

```typescript
import { normalizePositiveInt } from '@behind/common'

const current = normalizePositiveInt(query.current, 1, 100)  // (值, 兜底, max 上限)
```

- 分页参数要设 **max 上限**（列表 size 上限 100），防止恶意大分页拖库——`normalizePositiveInt` 第三参即 max
- 列表接口固定 `status: SHARE_STATUS.ONLINE`（C 端只看已上架）；后台管理接口不过滤

### 17.5 后端 Controller 三件套（实际写法）

```typescript
@routeConfig({ method: 'get', path: '/share/list', summary: '...', tags: ['资源分享'] })
@responses(commonResponse({ data: z.object({...}) }))   // commonResponse 来自 @/controller/common
async list(ctx: Context) {
  try {
    const result = await shareService.list({...})
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取分享列表成功', data: result })
  } catch (e: unknown) {
    ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取分享列表失败', data: null })
  }
}
```

- 错误码透传：`e?.code || ResponseCode.INTERNAL_ERROR`（Service 层抛 `BusinessError` 带 code）
- 计数用 `Model.increment('viewCount', { by: 1, where })` **原子自增**，禁止读改写
- 副作用富化（如 TMDB 元数据）用 `void service.xxx().catch(log)` **fire-and-forget**，不阻塞响应
- Controller 内禁止写 SQL，急用模型可 `(await import('@/config/db')).default.models.Xxx`（少见，Share.publicByHash 先例）

### 17.6 鉴权中间件选型

- 全局 `jwtMiddleware`：只解析 token 挂 `ctx.decode`，**不强制**（公开接口直接用）
- 路由级 `jwtMust`：强制登录；**dev 环境仅回环地址（127.0.0.1/::1）自动放行**，私网段等同外网
- 管理接口实际统一 `jwtMust + roleMust('admin')` 中间件（2026-10-10 全仓核实）；**唯一例外是博客作者接口 `roleMust('editor','admin')`**（见 §8.1 博客域）；`permissionMust('share:manage')` 与 `@RequirePermission()` / `@RequireRole()` 装饰器**均不存在**（SeoController 有「后续接入」规划注释，勿参考为现状）；`share:manage` 权限标识仅用于 WS 订阅鉴权（`main.ts` `authorizeSubscription`）
- 双头：`Authorization`（Basic + JWT）+ `Blade-Auth`（纯 JWT）

### 17.7 前端请求层特性（api/request.ts）

axios 实例带三个自定义 config（已 `declare module 'axios'` 类型增强）：

- `ignoreLogin: true` — 不要求登录（不发登录弹窗）
- `noToken: true` — 不携带 JWT
- `silent401: true` — 静默处理 401，不弹登录框（启动验证 token 用）
- 双 token 从 localStorage 读：`Authorization`（含 Bearer 前缀）+ `Blade-Auth`（纯 JWT，去 Bearer）
- 401 会走 `openLoginModal` / `waitForLogin` 登录流程（`composables/authFlow.tsx`）

### 17.8 响应链式判断（ResponseChain）

`reqResolve` 返回的响应对象带链式方法，业务代码惯用：

```typescript
const res = await adminGetShareDetail(id)
if (!res?.isSuccess()) { message.error('获取详情失败'); return }
const detail = res.getData()
```

- 注意：`reqToast` 之外的**手动判断**场景（如需要拿 data 做分支）用 `res.isSuccess()` + `res.getData()`，失败 toast 仍交给 reqToast 统一处理
- `@pkg/utils` 对 `@pkg/ui` 是函数内 dynamic import（避免 ESM 循环依赖），不要改成顶层 import

### 17.9 WS 实时通道（services/realtimeClient.ts）

- 单例 `RealtimeClient`，token 从 localStorage `Blade-Auth` 读，拼到 `?token=` 查询参数
- WS 地址跟随 `VITE_APP_REQUEST_BASE_URL || VITE_APP_BASE_API`，生产自动 `wss://play.fight4beauty.com/ws/realtime`（env 见 §6 生产 API 入口；旧 api 域 Tunnel 已废弃）
- 内置：断线自动重连、`subscribe(key, handler)` 按 key 订阅、重连后自动重发订阅集合
- 事件带 `sequence`/`eventId`，**无重放**——消费方必须自己兜底（安全超时模式见 §17.2）

### 17.10 useModal 命令式弹窗模式

项目弹窗不用 `<Modal v-model>`，用 `useModal` 命令式 API：

```tsx
let modal: { close?: () => void } | null = null
modal = useModal({
  title: '资源详情',
  width: 760,
  rootClassName: 'admin-share-detail-modal',   // 弹窗样式钩子，样式写进页面 index.scss
  content: () => <SomeModal ... onClose={() => modal?.close?.()} />,
  actions: () => (<><Button type="primary" onClick={...}>确定</Button><Button onClick={() => modal?.close?.()}>关闭</Button></>)
})
```

- `content`/`actions` 必须**渲染函数**（惰性求值），不是 VNode
- 子组件通过 `onClose` 回调通知父级关闭，父持 `modal?.close?.()`
- `rootClassName` 配合页面 scss 穿透弹窗样式

### 17.11 后端 404 / SPA 回退机制（app/index.ts）

- 中间件链 14+ 个 `.use()`：koaBody → logger → CORS（OPTIONS 直接 204）→ jwtMiddleware → 静态资源 7 个挂载 → 主路由 → /api 路由 → SPA 回退 → 404
- SPA 回退是**后置处理**（先 `await next()` 再判 404），按 `/mini-app` → `/yesong-admin` → `/admin` 顺序回退 index.html
- 404 按Accept 协商：浏览器（text/html）→ 302 前端站；API 客户端 → 404 JSON 契约
- 非白名单 404 会落库 `illegal_request` 表（`logIllegalRequest`），调试时注意别被采集干扰
- 裸根路径 `/` 返回 SEO landing HTML（canonical 指向 fight4beauty.com）

### 17.12 前端 API 目录组织

- `api/<模块>/index.ts` 一个模块一个目录，`api/index.ts` 聚合导出（注意：目前只导出 config/tool/user，share 等模块**各自显式 import**）
- 请求类型：`ResponseData<D>`（单条）/ `ResponsePaginationData<Record>`（分页 records/total/current/size）
- 分页入参：`RequestPagination<T>` = `{ current, size } & T`

### 17.13 数据库/模型技巧

- `sync({alter:true})` + 列定义 `unique: true` 会产生重复索引（历史 bug：slug_2..slug_62）——唯一索引必须定义在**表级 indexes**，不写在列上
- 状态枚举统一放 `@/config/shareEnums`（后端）/ `@/constants/share`（前端），两处需人工保持一致
- 启动时 `initDatabase()` 自动建表 + 差集 DROP 未注册表（三层安全阀：env 开关/非空表只告警/保护名单），新增模型必须注册进 `config/db` 否则会被清表

### 17.14 开发环境坑（实测记录）

- 公司环境 shell 代理不通外网，外部 HTTP 请求让**后端 Node 代发**（如爬取/搜刮接口）
- Git Bash curl 直接传中文会变 U+FFFD：中文请求体先 `Write` 写文件再 `curl -d @file`
- **项目没有 Tailwind**（全仓无依赖、postcss 仅 autoprefixer，`apps/admin/src/styles/tailwindcss.css` 是无人引用的孤儿文件）；**transition/animation 内禁用 `var(--ease-out)`、`var(--default-transition-duration)`、`var(--blur-*)`**——这批变量全仓无定义，var() 解析失败会让**整条声明静默失效**（transition 退化为 all 0s 动画瞬变僵硬，2026-09-14 抽屉动效实测中招）。曲线写字面量 `cubic-bezier(...)` 或用已定义的 `--interaction-easing`（见下），排查动效/字号/模糊"不生效"先查这条
  - **2026-11-27 更新**：`packages/ui/src/styles/settings.scss` 的 `:root`（@pkg/ui/lib.ts 全局引入）已补齐全部缺失 token：字号阶梯 `--text-xs/sm/base/lg/xl`（12/14/16/18/20px，根字号 14px 故用 px）、曲线 `--interaction-easing`（`cubic-bezier(0.32, 0.72, 0, 1)`）、时长 `--interaction-transition`（220ms）与 `--interaction-transition-fast`（150ms）、字重 `--font-weight-regular/medium/semibold/bold`（400/500/600/700），均可按语义直接引用；曲线替代名是 `--interaction-easing`，**不是**幽灵变量 `--default-transition-timing-function`。同日已完成全仓收敛：46 处 `var(--text-*, 兜底值)` 按兜底值反推语义档位（10~12.25px→xs、14px→sm、16px→base、18px→lg、20px→xl），71 处 `var(--ease-out, ease)` / `var(--default-transition-duration, 0.2s|150ms)` / `var(--font-weight-*, 数字)` 改为对应 token（bold 的 600 归 semibold、700 归 bold），并修复 `surface.scss` 4 处裸引用导致的 transition 整条失效。同日补 `--radius-xs`(2px，全仓 35 处微圆角)与 `--ui-media-scrim`/`--ui-media-scrim-text`（图片底衬，两主题同值）；零散字号收敛到既有五档最近值，不新增档位。**新代码不要再写兜底值，也不要再用 `--ease-out` / `--default-transition-duration`（仍未定义）**
- `.env.development` 后端端口是 **3279**（非 30033），键名是 `USER_NAME`（非 ADMIN_USER_NAME）
- `.temp` 临时脚本用 `createRequire` 引 app 依赖（脚本在 app 目录外解析不到 pnpm 依赖）
- pan-crawl 等部分路由挂在 `/api` 前缀下，前端请求路径写 `/api/pan-crawl/...`

### 17.15 @pkg/ui 封装组件的主题覆盖样式写法（2026-09-14 增补）

给封装组件写主题变量覆盖（压过 antd cssinjs 注入样式）时：

- cssinjs 规则形如 `:where(<hash>)`——`:where` 只把 hash 段特异性归零，**后面的类链照样计特异性**；覆盖方用同元素双类开头即可压过：`.ice-pagination.ice-pagination .ice-pagination-xxx { ... }`
- 覆盖写在封装组件的 `style.scss`（CSS 变量驱动，明暗主题自动生效），并在 `lib.ts` **显式导出**遮蔽 `export *` 兜底
- 参考实现：`frontApps/packages/ui/src/components/pagination/`（commit `7bfe288a`，浏览器实测暗色+自定义主题色通过）

### 17.16 @pkg/ui 封装组件的主题与用法坑集合（2026-09 下旬实锤）

- `Input` **无 `TextArea` 静态子组件**，多行输入写 `type="textarea"`（先例 `a08a3c1e`）；textarea 曾被单行固定高度压扁，已修 `textarea.ice-input { height: auto }`
- `Select` 曾缺 `modelValue` 映射致 v-model 静默失效——封装组件暴露 v-model 必须显式映射，改完浏览器实测
- `Tag` 有 `color="primary"` 主题变体（`62d98159`）；`Modal.confirm` 静态弹窗脱离主题上下文会露 antd 默认蓝，已补 `.ice-confirm` 容器链覆盖（`930dcb12`）——**静态/命令式弹窗同样要过主题**
- 暗色主题下 `--ice-color-primary-50/100/200` 是**固定浅色阶**，不随明暗切换，暗色背景上用必浅底浅字；改用 `color-mix(var(--ice-color-primary) N%, transparent)`（`f463e831` ExpandList 激活态案例）

### 17.17 开发服务器与多实例坑

- vite 会混合缓存 workspace 包源码，改包后页面不生效先 `touch` 入口文件再让 HMR 重扫
- `import.meta.hot` 在 vite 缓存重置时会丢回调挂点，跨重载单例（WS 客户端等）用 `globalThis` 挂载规避
- pnpm peer 分裂会装出多份 vue/vue-router 实例（症状：页面空白、路由不动），`frontApps/apps/admin/vite.config.ts` 已配 `resolve.dedupe: ['vue','vue-router','pinia']`，新引入前端包时保持

### 17.18 后台布局与 SearchTable 高度机制

- 固定高度的 flex 滚动容器里，子项必须 `flex-shrink: 0`，否则列表/卡片被压扁
- `SearchTable` 的 `scroll.y` 靠宿主容器测量，高度链上任一环"auto↔固定"摇摆会触发测量循环收敛失败；表格区高度写死或由 flex 链稳定供给
- 移动端断点 **768**：抽屉布局、Modal footer 换行、safe-area + iOS 曲线动效已落地（`MainLayout/style.scss`、`styles/design-tokens.scss`），改布局先看这两处

### 17.19 Share 多领域元数据与仓储层纪律（2026-09 下旬格局）

- **读路径已 item 化**（2026-09-22，详见 §8.1）：C 端读写以 `share_item` 为准，旧 film/map 边只读不再写；`/share/works` 为过渡接口（新代码勿再依赖）
- 仓储层**禁 `sequelize.query` 原生 SQL**，一律 Sequelize schema 查询（model + Op + attributes）；works 聚合链已改子查询分页 + 轻量 COUNT + SQL 投影，120s → 1.5s（2026-11-19 原生 SQL 治理：service/cron 层业务查询同步收敛——cron_log/pan_crawl_task/blog 三表查询下沉 repository，直连 Model 手写分页待治，见 `.docs/11-19/后端基础逻辑复用治理需求文档.md`）
- **原生 SQL 白名单（2026-11-19 登记，三类豁免）**：①运维 DDL/DB 特性（AppLogRepository 的 `SET SESSION information_schema_stats_expiry`/`OPTIMIZE TABLE`、database-check 动态表名计数）；②JSON 路径操作符等 ORM 难等价表达的聚合（ShareRepository.findTmdbInventoryRows、MailReportService 的 workflow_run_step/cron_job JSON_EXTRACT 关联聚合）；③手写迁移 migrations/。豁免须在代码注释标注「原生 SQL 豁免登记」+ 理由 + replacements 绑定声明；新增白名单场景须先在本节登记
- 外部领域 API（TMDB / Google Books / bgm.tv / Steam / RAWG）公司网络不可直连，走 **Cloudflare Workers 反代**（HMAC 验签，密钥单一数据源存 `cron_config` 表）；provider 请求须带 `Referer`；连通性现状：Steam 可用、RAWG 被墙、bgm.tv 被墙（海报域名 `lain.fight4beauty.com`）
- AI 内容类型清洗后资源按 `kind` 路由降级纯文本展示；书籍行 googlebooks 富化 + C 端海报卡渲染
- 参考文档：`.docs/09-21/AI资源类型清洗实施总结与剩余任务.md`、`.docs/09-21/反代HMAC验签Worker脚本.md`

### 17.20 工具箱注册表模式（frontApps/apps/admin/src/views/tools/）

- 工具箱门户由 `src/constants/tools` 的 `TOOL_REGISTRY` + `TOOL_CATEGORIES` 驱动，每工具一个目录 + `ToolPageShell` 外壳（`isToolAvailable` 控制上线态）；新工具"建目录 → 注册表登记"两步，不碰门户页
- 工具全部**本地计算、数据不出浏览器**（SEO description 明示）；入口 routeMeta 在 `views/tools/index.tsx`；上线态由 `constants/tools.ts` 的 `RELEASED_WAVE = 5`（2026-12-04 实测）控制——`wave <= RELEASED_WAVE` 已上线，否则门户渲染「规划中」占位，**新增工具不改此值**
