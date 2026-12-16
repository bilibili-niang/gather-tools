import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['.test/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    isolate: true,
  },
  resolve: {
    alias: {
      '@behind/common': path.resolve(__dirname, './packages/shared/src'),
    },
  },
})
