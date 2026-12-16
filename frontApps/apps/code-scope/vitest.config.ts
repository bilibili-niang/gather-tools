import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

// engine 单测（B1/B2 规则表逐行用例自阶段 1 补齐）
export default defineConfig({
  resolve: {
    alias: {
      '@engine': fileURLToPath(new URL('./engine/src', import.meta.url)),
    },
  },
  test: {
    include: ['engine/tests/**/*.test.ts', '.test/**/*.test.ts'],
    environment: 'node',
  },
})
