/**
 * 类型定义导出
 */

// 从工具函数中重新导出类型
export type { FileCategory } from '../utils/file'

// 从组合式函数中重新导出类型
export type { PaginationOptions } from '../composables/usePagination'
export type { SnackbarState, SnackbarType } from '../composables/useSnackbar'

// 从 Store 中重新导出类型
export type { ThemeType } from '../stores/theme'
