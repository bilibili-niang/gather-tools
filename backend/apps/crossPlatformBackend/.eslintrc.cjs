/**
 * backend eslint 最小配置（2026-10-14 工程化优化：lint 脚本从「必失败」修复为可运行）
 * 原则：只开确定性正确性规则，风格类交给代码评审；存量零豁免起步，新规则需讨论后加
 */
module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  parserOptions: { ecmaVersion: 2022, sourceType: 'module' },
  plugins: ['@typescript-eslint'],
  ignorePatterns: ['dist', 'node_modules', 'static'],
  rules: {
    'no-async-promise-executor': 'error',
    'no-cond-assign': 'error',
    'no-constant-condition': 'error',
    'no-debugger': 'error',
    'no-dupe-args': 'error',
    'no-dupe-keys': 'error',
    'no-duplicate-case': 'error',
    'no-empty': ['error', { allowEmptyCatch: true }],
    'no-fallthrough': 'error',
    'no-func-assign': 'error',
    'no-import-assign': 'error',
    'no-loss-of-precision': 'error',
    'no-irregular-whitespace': 'error',
    'no-regex-spaces': 'error',
    'no-unsafe-finally': 'error',
    'no-unsafe-negation': 'error',
    'no-unused-vars': 'off',
    '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    'use-isnan': 'error',
    'valid-typeof': 'error'
  }
}
