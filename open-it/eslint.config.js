import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import skipFormatting from '@vue/eslint-config-prettier/skip-formatting'
import pluginVue from 'eslint-plugin-vue'

// Open It 前端 lint（eslint flat config + vue 插件，工具栈与主仓 frontApps 同源）
// 结构：vue recommended（含安全项）→ ts recommended → skip-formatting（格式权移交 prettier，见 .prettierrc.json）
export default defineConfigWithVueTs(
  {
    ignores: [
      'dist/**',
      'src-tauri/**',
      'node_modules/**',
      'coverage/**',
      'public/**',
      // 旧实现参考件（契约真源已迁 bridge.ts，见 .docs/10-23/OpenIt文档索引.md），不按现行规范审
      'packages/types/bindings.ts',
    ],
  },

  pluginVue.configs['flat/recommended'],
  vueTsConfigs.recommended,
  skipFormatting,

  {
    rules: {
      // 查看器目录即组件（CsvView / TextView 已合规），Home/App 单词名豁免噪音大
      'vue/multi-word-component-names': 'off',
      // `_` 前缀参数豁免（与 tsconfig noUnusedParameters 的下划线约定一致）
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
)
