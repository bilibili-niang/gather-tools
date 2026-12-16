import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import vueJsx from '@vitejs/plugin-vue-jsx'
import { fileURLToPath, URL } from 'node:url'

// Open It 前端逻辑单测：测试统一放 open-it/.test/（与主仓 .test/ 规范同构，随工程迁移）
export default defineConfig({
  plugins: [vue(), vueJsx()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@open-it/types': fileURLToPath(new URL('./packages/types/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['.test/**/*.test.ts'],
    globals: false,
  },
})
