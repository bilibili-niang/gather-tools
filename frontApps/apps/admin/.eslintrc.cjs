/* eslint-env node */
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
    'no-console': process.env.NODE_ENV ===  'production' ? 'warn' : 'off',
    'no-debugger': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'vue/no-unused-components': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    '@typescript-eslint/no-unused-vars': process.env.NODE_ENV === 'production' ? 'warn' : 'off',
    'space-before-function-paren': 'off',
    camelcase: 'off',
    'promise/param-names': 'off',
    'vue/no-setup-props-destructure': 'off',
    'vue/multi-word-component-names': 'off',
    // 允许在模板中使用 PascalCase 组件名，例如 <Button>
    'vue/component-name-in-template-casing': 'off',
    // 允许可能被识别为保留名的组件名（如 Button），以便与 UI 库保持一致
    'vue/no-reserved-component-names': 'off'
  },
  overrides: [
    {
      files: ['**/__tests__/*.{j,t}s?(x)', '**/tests/unit/**/*.spec.{j,t}s?(x)'],
      env: {
        mocha: true
      }
    },
    {
      // 页面标题防冗余（2026-11-18）：左侧菜单已展示页面标题，页面主表格的
      // useSearchTable config 禁止再传 title（重复渲染 h2 标题）。
      // title 仅限同页多表格区分区块场景（如 shareHealth「健康度趋势/异常资源」），
      // 此类文件在 overrides 豁免。规则详情见 AGENTS.md §7.8。
      files: ['src/views/**/*.tsx', 'src/views/**/*.vue'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector:
              "CallExpression[callee.name='useSearchTable'] > ObjectExpression > Property[key.name='title']",
            message:
              '页面级 useSearchTable 禁止传 title：左侧菜单已展示页面标题，重复渲染属冗余。同页多表格需区分区块时，将本文件加入 .eslintrc.cjs 的豁免列表（参考 views/admin/shareHealth）。'
          },
          {
            // 多语言防回潮（2026-11-26，.docs/11-25/admin多语言需求.md P2 收官）：
            // views 下 JSX 文本节点的中文必须走 t()/bridgeT()。
            // 只禁 JSXText（UI 文案形态），不 Literal——routeMeta.title（菜单/标题回退）、
            // 后端数据比较值（如「资源分类」）、豆瓣分类原名等字符串字面量合法。
            selector: "JSXText[value=/[\u4e00-\u9fa5]/]",
            message:
              'JSX 中文文本需走 i18n（t/bridgeT，消息域见 locales/），见 .docs/11-25/admin多语言需求.md'
          }
        ]
      }
    }
  ]
}
