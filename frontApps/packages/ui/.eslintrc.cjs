/* eslint-env node */
// @pkg/ui lint 配置（2026-12-01 技术债清偿）：镜像 admin 的 .eslintrc.cjs 基础规则集。
// 工具链说明：包内 devDep 的 eslint 是 v9（flat config 时代且未装任何插件），
// 为零 lockfile 变更，lint 脚本直调 workspace 根的 eslint 8（与 admin 同版本同插件链），
// 插件/extends 经 node 解析向上命中 frontApps/node_modules 根依赖。
// admin 专属 overrides（views 标题防冗余 / JSXText 中文禁令）不适用本包，未镜像。
require('@rushstack/eslint-patch/modern-module-resolution')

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
    'no-console': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'vue/no-unused-components': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    '@typescript-eslint/no-unused-vars': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'space-before-function-paren': 'off',
    camelcase: 'off',
    'promise/param-names': 'off',
    'vue/no-setup-props-destructure': 'off',
    'vue/multi-word-component-names': 'off',
    // 允许模板中使用 PascalCase 组件名（与 UI 库习惯一致），同 admin 口径
    'vue/component-name-in-template-casing': 'off',
    'vue/no-reserved-component-names': 'off'
  }
}
