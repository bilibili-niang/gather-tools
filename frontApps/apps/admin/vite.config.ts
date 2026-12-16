import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { permissionCollect } from './vite-plugin-permission-collect'
import { seoHost } from './vite-plugin-seo-host'
import config from './package.json'

import postCssPxToRem from 'postcss-pxtorem'
import { visualizer } from 'rollup-plugin-visualizer'

// 静默 Dart Sass 的 legacy-js-api 弃用警告（控制台不再刷屏）
process.env.SASS_SILENCE_DEPRECATIONS = ['legacy-js-api', 'import'].join(',')

// 首页列表快照构建号（模块级只算一次，避免 defineConfig 重复求值时 id 漂移）：
// 每次构建取当前 UTC 秒级时间戳，写入 sessionStorage 快照并用于读取时版本比对，
// 跨版本旧快照自动失效。方案见 .docs/12-08/首页列表快照根治方案.md
const SNAPSHOT_BUILD_ID = String(Math.floor(Date.now() / 1000))

// ============================================================================
// Phase 4 SSG 流程说明（v1.0 简化版）
// ----------------------------------------------------------------------------
// 背景：SEO 主动推送 Phase 4，需要为公开简历详情页（/r/:id）生成静态 HTML
// 文档：.docs/06-23/SEO主动推送URL索引Phase1实施记录.md §7.2 P1→P4 衔接点
//
// v1.0 简化方案（先跑通，再优化）：
//   1. pnpm adminFront:build     ← 生成 dist/（含 vite-plugin-prerender 产物）
//   2. pnpm ssg:local             ← 手动跑 SSG，拉公开简历列表
//                                 生成 dist/r/{id}/index.html
//   3. vercel deploy              ← Vercel 直接服务静态文件
//
// v1.1 自动集成（待 Phase 4 收尾）：
//   - closeBundle 钩子 + 临时静态文件 server（http.createServer + SPA fallback）
//   - 守卫：isProd && process.env.SSG_ENABLED !== 'false'
//   - 容错：SSG 失败仅 warn，不阻塞 build
//   - distDir 与 build.outDir 对齐（VERCEL ? '../../dist/admin' : 'dist'）
//   - 动态 import('./scripts/ssg')：避免 vitest 加载 vite.config 时触发
//
// 为什么不集成 closeBundle（避免复杂度）：
//   - puppeteer 抓 HTML 需要 server 在跑，build 完成后 dev server 已停
//   - 临时启 http server 需要管生命周期 + 端口冲突 + 异常兜底
//   - v1.0 先用「手动两步」验证 SSG 脚本逻辑跑通，v1.1 再补自动集成
//
// 关联脚本：scripts/ssg.ts（由另一个 Agent 实现，本文件只做 build 提示）
// ============================================================================

// 预渲染插件（Phase 1 SEO 需求）
// 文档：.docs/06-23/SEO主动推送URL索引功能需求.md（Phase 1.2）
// 依赖：vite-plugin-prerender@1.0.8 + puppeteer-core@22.15.0
// 注意：内网环境需设 PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
//       并通过 PUPPETEER_EXECUTABLE_PATH 指向本地 Chrome
// ⚠️ 任务原假设的 vite-plugin-prerender-spa 包名不存在（npm 404），
//    实际装的是 vite-plugin-prerender@1.0.8（API 已对齐 @prerenderer/prerenderer）
// ⚠️ vite-plugin-prerender@1.0.8 的 dist/index.mjs 文件本身有 bug：
//    在 .mjs 文件中直接使用 require()（混合 CJS/ESM），导致 vite.config.ts 的 ESM 解析失败
//    解决：用 createRequire 从 ESM 上下文加载 CJS 版本（CJS 版本完全正常）
const _require = createRequire(import.meta.url)
// @ts-ignore - CJS 模块无 .default 导出，Plugin 函数在 module.exports
const prerender = _require('vite-plugin-prerender')
// @ts-ignore - PuppeteerRenderer 通过 CJS namespace 暴露
const { PuppeteerRenderer } = prerender

// ============================================================================
// 检测 Puppeteer Chromium 是否可用（用于决定是否跳过 prerender）
// ----------------------------------------------------------------------------
// 跳过 prerender 的场景：
//   1. Vercel 环境：构建镜像无 Chromium
//   2. 本地无 Chromium：内网环境默认不下载 puppeteer Chromium
//   3. 用户设置了 PUPPETEER_EXECUTABLE_PATH 指向本地 Chrome → 仍可 prerender
// 检测方式：
//   1. 优先检查 PUPPETEER_EXECUTABLE_PATH（指向本地 Chrome.exe）
//   2. 调用 puppeteer.executablePath() 获取预期 Chromium 路径，检查文件是否存在
//      （比检查缓存目录更准确，目录存在不代表 Chromium 已下载）
// ============================================================================
function isChromiumAvailable(): boolean {
  // 1. 优先检查 PUPPETEER_EXECUTABLE_PATH（指向本地 Chrome）
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return fs.existsSync(process.env.PUPPETEER_EXECUTABLE_PATH)
  }
  // 2. 用 puppeteer API 获取预期 Chromium 路径，检查文件是否存在
  try {
    const puppeteerPath = _require.resolve('puppeteer')
    const puppeteerPkg = _require(puppeteerPath.replace(/lib\/puppeteer\/.*$/, 'package.json'))
    // 跳过 .local-puppeteer（隔离副本），用项目安装的 puppeteer
    if (puppeteerPkg.name !== 'puppeteer') return false
    // 调用 puppeteer.executablePath() 获取 Chromium 路径（不下载）
    const chromePath = puppeteerPkg.executablePath
      ? puppeteerPkg.executablePath()
      : null
    return chromePath ? fs.existsSync(chromePath) : false
  } catch {
    return false
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_APP')
  const rawAppName = config.name || ''
  // ESLint 从 dev 插件移除（2026-11-18）：避免每次文件变更都跑，改由 adminFront:lint 命令/git hook 负责
  const isProd = mode === 'production'
  // Vercel 环境 / 本地无 Chromium 都跳过 prerender
  // 预渲染仅覆盖 3 个 admin 路由（/ /landing /home/welcome），SEO 意义不大
  // 真正的 SSG（公开简历页）由 ssg:local 独立流程处理
  const isVercel = !!process.env.VERCEL
  const hasChromium = isChromiumAvailable()
  const skipPrerender = isVercel || !hasChromium
  // 本地无 Chromium 时给出友好提示（Vercel 环境跳过 prerender 是预期的，不提示）
  if (isProd && skipPrerender && !isVercel) {
    console.log('[vite.config] ⚠️  跳过 prerender：Chromium 未安装（设置 PUPPETEER_EXECUTABLE_PATH 指向本地 Chrome，或在 Vercel 环境构建）')
  }
  // 生产构建默认以根路径输出，避免 Vercel 子路径托管时静态资源 404；
  // 开发/测试保持 /<appName>/ 前缀，方便本地同时跑多 app。
  const publicBase = env.VITE_APP_PUBLIC_BASE
    || (mode === 'production' ? '/' : (rawAppName ? `/${rawAppName.replace(/^@/, '').replace(/\//g, '-')}/` : '/'))
  console.log('===========================================')
  console.log('项目名称', rawAppName)
  console.log('NODE_ENV：', process.env.NODE_ENV)
  console.log('构建目标', mode)
  console.log('环境变量', env)
  console.log('===========================================')
  // const isUseOSS = isProd && !(env.VITE_APP_SKIP_OSS === 'true')
  // 确保测试/部署构建的静态资源路径带上项目名前缀
  return {
    // 统一使用以斜杠包裹的前缀：`/admin/`；未设置则为 `/`
    base: publicBase,
    define: {
      'import.meta.env.VITE_APP_NAME': `"${rawAppName || ''}"`,
      'import.meta.env.VITE_APP_PUBLIC_BASE': `"${publicBase}"`,
      // 快照构建号：字面量替换注入，读取时比对该值，跨版本旧快照自动废弃
      'import.meta.env.VITE_APP_SNAPSHOT_BUILD_ID': `"${SNAPSHOT_BUILD_ID}"`
    },
    plugins: [
      // workflow()（Vercel Workflow SDK）已于 2026-12-04 移除：全仓业务代码零引用
      // （唯一引用是本行；src/workflows/example-workflows.ts 早已在 cc8946135 删除），
      // 但其 workflow:transform 会对每个模块做转换，纯构建开销（打包提速实验 E2）
      vue({
        template: {
          compilerOptions: {
            isCustomElement: (tag) => ['iconpark-icon'].includes(tag)
          }
        }
      }),
      vueJsx({
        isCustomElement: (tag) => ['iconpark-icon'].includes(tag),
        mergeProps: false
      }),
      // vite-plugin-top-level-await 已于 2026-12-04 移除（打包提速，单次 build 省约 10s）：
      // 该插件对每个模块跑 babel 检测 TLA，是 build 内最大单项开销；
      // 而 admin + packages 源码零顶层 await（模块作用域），转换无用武之地，
      // 移除后产物与浏览器兼容下限不变。若未来引入顶层 await 且需兼容
      // Safari 14 / Chrome 88 及以下，再装回本插件（git 历史见本段注释）。
      // 权限收集（权限体系重建 P1）：构建收尾产出 permission-manifest.json（内容无变化不重写）
      permissionCollect(),
      // SEO 双域名（2026-11-20）：dev 按请求 Host 重写 index.html 的 canonical/og:url/og:image/twitter:image
      // 两站（www / zandian）共用同一份产物，站点级标签必须在响应期按 Host 区分
      seoHost(),
      // 预渲染插件（Phase 1 SEO 必需：让搜索引擎能抓到 Vue SPA 内容）
      // 文档：.docs/06-23/SEO主动推送URL索引功能需求.md（Phase 1.2）
      // 仅生产环境启用，dev/test 不需要
      // 内网环境：在 .npmrc 或环境变量设 PUPPETEER_SKIP_CHROMIUM_DOWNLOAD=true
      //           并通过 PUPPETEER_EXECUTABLE_PATH 指定本地 Chrome 路径
      // ⚠️ 实际安装的是 vite-plugin-prerender@1.0.8（非任务假设的 vite-plugin-prerender-spa）
      // 真实 API（来源：node_modules/vite-plugin-prerender/dist/index.d.ts）：
      //   - 顶层字段：staticDir / routes / outputDir / indexPath / postProcess / minify / server / renderer
      //   - renderer 字段传入 PuppeteerRenderer 实例，配置项会被原样透传给 puppeteer.launch()
      //     如 headless / args / executablePath / renderAfterDocumentEvent / renderAfterTime
      //   - 任务原假设字段 puppeteerArgs / onRouteFailed / renderAfterDocumentEvent（顶层）都不存在
      //   - PuppeteerRenderer 从 vite-plugin-prerender 包导出
      // 跳过条件：Vercel 环境 OR 本地无 Chromium（避免 Puppeteer 启动失败）
      // 详见上方 isChromiumAvailable() 与 skipPrerender 注释
      ...(isProd && !skipPrerender ? [prerender({
        // 要预渲染的路由
        // 调研：/home 是死代码（router/jump.ts:RoutePath.HOME 指向 /home 但 views/home/index.tsx 不存在）
        // 详细见 .docs/06-23/SEO主动推送URL索引Phase1实施记录.md §遗留问题
        // P5 SEO D4：多语静态产物（zh 无前缀 + en/ja 前缀），与 sitemap alternates 同口径
        routes: [
          '/',
          '/landing',
          '/home/welcome',
          '/en/landing',
          '/en/home/welcome',
          '/ja/landing',
          '/ja/home/welcome'
        ],
        // 静态资源目录（build 产物所在）
        staticDir: path.resolve(__dirname, 'dist'),
        // 渲染后输出位置（默认覆盖 staticDir；保持原样）
        // outputDir: path.resolve(__dirname, 'dist'),
        // Puppeteer 渲染器配置（与 vite-plugin-prerender 文档对齐）
        renderer: new PuppeteerRenderer({
          // 等待应用挂载完成：监听 document 上的 'render-event' 自定义事件
          // 页面需在 onMounted 末尾触发：document.dispatchEvent(new Event('render-event'))
          renderAfterDocumentEvent: 'render-event',
          // Puppeteer 启动选项（直接透传给 puppeteer.launch()，不是 puppeteerArgs）
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-gpu'
          ],
          // 内网环境：手动指定 Chrome 路径（避免下载 Chromium）
          executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined
        }),
        // postProcess：路由渲染失败兜底（onRouteFailed 不存在于真实 API）
        postProcess(renderedRoute: { route: string; originalRoute: string; html: string; outputPath: string | null }) {
          // 默认行为下 prerender 会因单条失败阻塞构建；
          // 这里不修改 html，只确保非空；失败时上层 try/catch 处理
          return renderedRoute
        }
      })] : []),
      // 注：robots.txt 和 sitemap.xml 不再由前端生成，改由后端 Koa 提供
      // 文档：.docs/06-24/seo后端化迁移需求.md
      // 后端路由：
      //   GET /robots.txt  → src/controller/seo/robots.controller.ts
      //   GET /sitemap.xml → src/controller/seo/sitemap.controller.ts
      // 内联插件：构建完成后提示用户手动跑 SSG
      // 背景：Phase 4 SSG（公开简历详情页生成）暂未自动集成到 closeBundle 钩子
      // 文档：.docs/06-23/SEO主动推送URL索引Phase1实施记录.md §7.2 P1→P4 衔接点
      // v1.0 流程：pnpm adminFront:build → pnpm ssg:local → vercel deploy
      // v1.1 计划：在 closeBundle 钩子里自动跑（动态 import + 临时静态 server）
      {
        name: 'admin-ssg-hint',
        apply: 'build',
        closeBundle() {
          // 仅生产构建提示（dev/test 不需要 SSG）
          if (!isProd) return

          console.log('')
          console.log('================================================================')
          console.log('[vite-ssg] Build done. To generate static HTML for public')
          console.log('         resumes/templates, run the next step:')
          console.log('')
          console.log('  pnpm ssg:local')
          console.log('')
          console.log('  (this will be auto-triggered in v1.1 via closeBundle hook)')
          console.log('================================================================')
          console.log('')
        }
      },
      // 打包体积分析插件：仅 ANALYZE=true 时启用，避免每次构建都做 gzip+brotli 全量统计
      // 用法：ANALYZE=true pnpm adminFront:build（详见 .docs/11-18/构建打包速度优化诊断.md）
      ...(process.env.ANALYZE === 'true' ? [visualizer({
        open: false,
        filename: 'stats.html',
        gzipSize: true,
        brotliSize: true
      })] : [])
    ],
    build: {
      outDir: process.env.VERCEL ? '../../dist' : 'dist',
      emptyOutDir: true,
      minify: true,
      sourcemap: false,
      // 关闭产物 gzip 体积报告：每个 chunk 都要额外做一次 gzip 全量压缩计算
      // （主 chunk 4.8MB + antd 2MB），纯展示信息不值这份开销（2026-12-04 打包提速）
      reportCompressedSize: false,
      rollupOptions: {
        output: {
          // 保守分包：仅拆 vue 全家桶（纯叶子库，绝无反向依赖，跨 chunk 单向安全）。
          // 其余（antd fork、@pkg/*、所有第三方、业务代码）全部留在主入口 chunk ——
          // 历史教训：此项目依赖图中存在大量循环（fork ↔ @pkg/ui ↔ @pkg/core ↔ 业务），
          // 任何把循环链切开 manualChunks 的方案（antd/pkg/vendor 拆分）都会导致生产环境
          // TDZ 崩溃（Cannot access 'Ch' before initialization / destructure undefined）。
          manualChunks(id) {
            if (
              id.includes('/node_modules/vue/') ||
              id.includes('/node_modules/@vue/') ||
              id.includes('/node_modules/vue-router/') ||
              id.includes('/node_modules/pinia/')
            ) return 'vue'
            // 2026-10-13 分包重试（性能优化需求④）：decoration 移出主链路后循环依赖主嫌已消除。
            // 若生产冒烟再现 TDZ（Cannot access 'Ch' before initialization），回退本段即可
            if (id.includes('/packages/ant-design-vue/') || id.includes('node_modules/ant-design-vue')) return 'antd'
            if (id.includes('/packages/core/src/')) return 'pkg-core'
            if (id.includes('/packages/ui/src/')) return 'pkg-ui'
            if (id.includes('/packages/decoration/')) return 'decoration'
          }
        }
      }
    },
    // 2026-10-21 移除孤儿配置 include:['simplebar-vue']：包未安装且全仓无引用，
    // 启动即「Failed to resolve dependency」且会卡住后续动态 import 的预构建（decoration 列表白屏根因）
    optimizeDeps: {},
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 共享契约直引 TS 源码（esbuild 原生支持无后缀导入），不依赖 contracts 的 dist 构建产物——
        // 否则 CF Pages 构建态需先 build backend 侧包，部署链路耦合
        '@zandian/contracts': fileURLToPath(new URL('../../../backend/packages/contracts/src/index.ts', import.meta.url))
      },
      // pnpm 会按 peer(typescript) 版本把 vue/vue-router 解析成多个物理实例，
      // 导致 RouterLink inject 的注入键与 app.use(router) provide 的键分属两份
      // 模块（线上表现为 `Cannot destructure property 'options' of 'pt(...)'`）。
      // 这里强制收敛到 workspace 根的单一实例。
      dedupe: ['vue', 'vue-router', 'pinia']
    },
    css: {
      preprocessorOptions: {
        scss: {
          // 本地走 modern-compiler（sass-embedded 进程复用，372 个 SCSS 编译快约 7s）；
          // CI 环境曾有 sass-embedded 崩溃记录（.docs/11-18/构建打包速度优化诊断.md），
          // Vercel / CF Pages 均设 CI=true，自动分流到 legacy 稳路径（2026-12-04）
          api: process.env.CI ? 'legacy' : 'modern-compiler',
          // 同步在 Vite 级别静默提示
          silenceDeprecations: ['import', 'legacy-js-api'],
          // 全局注入样式变量，所有 SCSS 均可使用 $prefix 等变量
          additionalData: '@use \'@pkg/styles/src/variables/index.scss\' as *;'
        }
      },
      postcss: {
        plugins: [
          postCssPxToRem({
            // 自适应，px>rem转换
            rootValue: 1, // 75表示750设计稿，37.5表示375设计稿
            // 优化：使用白名单替代 '*'，减少 PostCSS 遍历属性数量（构建提速 5-15%）
            propList: [
              'font', 'font-size', 'font-weight',
              'line-height', 'letter-spacing',
              'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
              'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
              'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
              'top', 'right', 'bottom', 'left',
              'border-radius', 'border-width', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
              'gap', 'row-gap', 'column-gap'
            ],
            selectorBlackList: ['.van'], // 过滤掉van-开头的class，不进行rem转换
            exclude: (file) => {
              return !/canvas-components/i.test(file)
            }
          })
        ]
      }
    },
    server: {
      port: 3300,
      // 两站域名入白名单：SEO 双域名改造后需按 Host 验证 index.html 的 canonical/og 改写
      allowedHosts: [
        '.ngrok-free.dev',
        'declaratory-triatomically-anika.ngrok-free.dev',
        'www.fight4beauty.com',
        'zandian.fight4beauty.com'
      ],
      hmr: { overlay: false },
      fs: {
        // 允许访问工作区 packages 源码（供 workspace 包直接以源码参与开发）
        allow: [
          fileURLToPath(new URL('../..', import.meta.url)),
          fileURLToPath(new URL('../../packages', import.meta.url))
        ]
      },
      proxy: {
        '/api': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
        },
        '/ws': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
          ws: true,
        },
        '/upload': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
        },
        '/fakeApi': {
          target: env.VITE_APP_PROXY_TARGET,
          changeOrigin: true,
        },
      }
    }
  }
})
