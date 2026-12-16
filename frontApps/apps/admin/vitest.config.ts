/**
 * Vitest 独立配置
 *
 * 为什么单独写一份而不复用 vite.config.ts：
 * 1. vite.config.ts 里有 vite-plugin-prerender（puppeteer-core 依赖），在 test 环境无意义且加载慢
 * 2. vite-plugin-top-level-await / workflow 等生产相关插件不需要在单元测试里跑
 * 3. vitest 默认 include 不覆盖 monorepo 根的 .test/ 目录
 *
 * 文档：.docs/06-23/useSeoMeta单元测试跑通记录.md
 */
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    vue({
      template: {
        compilerOptions: {
          // 与 vite.config.ts 保持一致，避免 isCustomElement 警告
          isCustomElement: (tag) => ['iconpark-icon'].includes(tag)
        }
      }
    })
  ],
  // 测试环境不需要 PostCSS（也避免加载 CJS 格式的 postcss.config.js 报错）
  css: {
    postcss: {
      plugins: []
    }
  },
  // 允许 vitest 访问 root 之外的目录（monorepo 根 .test/）
  server: {
    fs: {
      allow: [
        fileURLToPath(new URL('../..', import.meta.url)),
        fileURLToPath(new URL('../../packages', import.meta.url)),
        fileURLToPath(new URL('../../../.test', import.meta.url)),
        // C02 契约治理：@zandian/contracts link 包 realpath 在仓库根 shared/，
        // contract-sync 冒烟测试还要直载后端 config/realtime 纯常量文件验证 re-export 链路
        fileURLToPath(new URL('../../../shared/contracts', import.meta.url)),
        fileURLToPath(new URL('../../../backend/apps/crossPlatformBackend/src', import.meta.url))
      ]
    }
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // 让测试文件能用相对路径访问 admin src
      '~admin': fileURLToPath(new URL('./src', import.meta.url)),
      // 让 @pkg/* 工作区包也能解析（vitest 在 admin app 目录跑，可继承 workspace 解析）
      '@pkg': fileURLToPath(new URL('../../packages', import.meta.url)),
      // 根 .test/（workspace 外）测试文件直接 import dayjs 的解析兜底（指向 admin 自身安装）
      dayjs: fileURLToPath(new URL('./node_modules/dayjs', import.meta.url)),
      // 组件冒烟测试（.test/ 外部文件）的 @vue/test-utils 解析兜底（挂在 ant-design-vue 包下）
      '@vue/test-utils': fileURLToPath(new URL('../../packages/ant-design-vue/node_modules/@vue/test-utils', import.meta.url)),
      // 同上：vue-router 兜底（组件测试真路由）
      'vue-router': fileURLToPath(new URL('./node_modules/vue-router', import.meta.url)),
      // 本地 fork 的 antd 入口兜底：main=CJS(require.context 不兼容 vite)，组件测试走 ES 入口
      'ant-design-vue': fileURLToPath(new URL('../../packages/ant-design-vue/index.esm.js', import.meta.url)),
      // 前后端共享契约包兜底（C02）：.test/ 测试文件向上解析不到 admin node_modules 里的 link symlink，
      // 直接指向共享包真源入口（app src 与后端文件内的同名导入不受此条影响，各自就近解析）
      '@zandian/contracts': fileURLToPath(new URL('../../../shared/contracts/src/index.ts', import.meta.url))
    }
  },
  test: {
    environment: 'jsdom',
    globals: false,
    // include 是相对 root（即 cwd Z:/utils/frontApps/apps/admin）的 glob
    // admin → frontApps → utils → .test，需往上 3 层
    include: [
      // 1. app 内本地测试（spec / test）
      'src/**/*.{test,spec}.{ts,tsx,js,jsx}',
      // 2. monorepo 根 .test/ 下的跨 app 单元测试
      '../../../.test/frontApps/**/*.{test,spec}.{ts,tsx,js,jsx}'
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // 隔离 jsdom：每个测试文件用独立 worker，避免 defineProperty 污染全局 document
    isolate: true,
    // 强制顺序执行：避免并行 case 互相污染
    fileParallelism: false,
    // 顺序跑（同一文件内），保证 afterEach 的 resetHead 能正常访问 document.head
    sequence: {
      hooks: 'list'
    },
    // 跨测试隔离兜底：jsdom 的 document.head 无法被完全替换为 null（native accessor），
    // 测试 SSR 用例会污染 head，setup 文件在每个 case 前后检查并恢复
    setupFiles: ['./.test-setup.ts']
  }
})