/**
 * 组件导出
 */

// FileIcon 组件
export { default as FileIcon } from './FileIcon/index.vue'

// ConfirmDialog 组件
export { default as ConfirmDialog } from './ConfirmDialog/index.vue'

// MonacoEditor 组件
export { default as MonacoEditor } from './MonacoEditor/index.vue'

// 组件类型定义
export interface FileIconProps {
  extension: string
  size?: number | string
}

export interface ConfirmDialogProps {
  title?: string
  message: string
  confirmText?: string
  cancelText?: string
  type?: 'info' | 'warning' | 'error' | 'success'
}
