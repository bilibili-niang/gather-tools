/* eslint-env node */
require('@rushstack/eslint-patch/modern-module-resolution')

// 与宿主 admin 同源规则；CodeScope 追加：electron/engine 目录 env
module.exports = {
  root: true,
  env: {
    node: true
  },
  extends: [
    'plugin:vue/vue3-essential',
    'eslint:recommended',
    '@vue/eslint-config-typescript',
    '@vue/eslint-config-prettier/skip-formatting'
  ],
  parserOptions: {
    ecmaVersion: 'latest'
  },
  rules: {
    'no-console': 'off', // 主进程日志是自测锚点（阶段 0 DoD）；F3 落地后收敛为 logger
    'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    'vue/multi-word-component-names': 'off',
    'vue/component-name-in-template-casing': 'off',
    'vue/no-reserved-component-names': 'off'
  },
  ignorePatterns: ['dist/**', 'dist-electron/**', 'release/**', 'engine/tests/fixtures/**']
}
