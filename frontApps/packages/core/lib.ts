// 基座组件
import BaseApp from './src/components/baseApp'
export * from './src/locale'
import useCrud from './src/hooks/useCrud'
import useModal from './src/hooks/useModal'
import useImagePreview from './src/hooks/useImagePreview'
import useImageSelector from './src/hooks/useImageSelector'
import test from './src/utils/test'

// 导出组件/方法
export { useLoginGuard } from './src/hooks/useLoginGuard'
export type { LoginRequiredEvent } from './src/hooks/useLoginGuard'
export type { Schema } from '@pkg/jsf'
export { default as request } from './src/api/request'
export * from './src/api/request'  // 导出 request 相关类型
export {
  BaseApp,
  useCrud,
  useModal,
  useImagePreview,
  useImageSelector,
  test
}
// 详情视图/预览相关 Hook
export { useDetailView } from './src/hooks/useDetailView'
export { default as usePreviewPage } from './src/hooks/usePreviewPage'
export { default as useWebView } from './src/hooks/useWebView'
export * from './src/hooks/useRequestErrorMessage'
export * from './src/hooks/useSchemaFormModal'
export { default as SchemaErrors } from './src/hooks/useSchemaFormModal/errors'

// 搜索表格相关导出
export {
  useSearchTable,
  // useTabSearchTable 的 { title, config } 形式不返回 refresh()，
  // WS/批量任务后按 tableKey 外部刷新需用它（2026-11-16 重新转发）
  useSearchTableRefresh,
  useTabSearchTable,
  useTableAction,
  useTableAddress,
  type SearchTableConfig
} from './src/components/search-table'

export { default as Spin } from './src/components/spin'
export { default as FileTree, isPlayableVideoNode, type FileTreeNode } from './src/components/file-tree'
export { type ImageDefine } from './src/components/image-selector/Resource'
export * from './src/utils'
export { default as useAddressSelector, type AddressData } from './src/hooks/useAddressSelector'
export { default as useContextMenu, type ContextMenuItem, type ContextMenuConfig } from './src/hooks/useContextMenu'
export { default as useUserStore } from './src/stores/user'
// 权限 Store（re-export,统一包入口收敛）
export { default as usePermissionStore } from './src/stores/permission'
// 权限/角色检查辅助函数
export { withRole, withPermission, type UserRolesInfo } from './src/stores/permission'
// 权限指令与包裹组件（权限体系重建 P1）
export { authDirective } from './src/directives/auth'
export { Auth } from './src/components/auth'
export { registerActions, defineAction, registerPreCondition, useAction, type ActionItem } from './src/hooks/useAction'
export {default  as Action} from './src/widgets/action'
export { default as emitter } from './src/utils/emitter'
// ===== 页面级导出（2026-10-23 规范整改：消除业务侧 @pkg/core/src/ 深路径引用）=====
export { default as AccountPage } from './src/views/permission/account'
export { default as RolePage } from './src/views/permission/role'
export { default as PermissionListPage } from './src/views/permission/list'
export { openRolePermissionModal } from './src/views/permission/role/permModal'
export { default as AccountTable } from './src/views/account/index'
export { $accountUpdate, $accountDetail, $changePassword } from './src/api/account'
export { default as LegoImageUploader } from './src/components/image-uploader'
export { default as useVideoPreview } from './src/hooks/useVideoPreview'

// 封装的通用选择器组件
export { default as useCommonSelector, CommonSelectorPropsDefine } from './src/hooks/useCommonSelector'

// 动作选择器
export { useActionSelector } from './src/hooks/useAction'

// 路由管理
export { default as router, defineRoute, type IRoute, registerRoutes, setLoginRequiredHandler } from './src/router'

// 部分请求
export { requestUploadFile } from './src/api/uploadImage'
export { default as useRequestErrorMessage, useResponseMessage } from './src/hooks/useRequestErrorMessage'
export * from './src/api/resume'

// 路由/Meta相关常量与Hook
export * from './src/constants'

// 状态管理
export { default as useAppStore, openSettings, closeSettings, initApp } from './src/stores/app'

export { default as Card } from './src/components/card'
// 资源卡/海报卡（2026-12-09 P2 纠错层：依赖 LINK_STATUS/PLATFORM_LABELS/tmdbImageUrl 业务契约，
// 不满足 @pkg/ui「纯展示」判据，自 ui 迁入）
export { default as ResourceCard } from './src/components/resource-card'
export { default as PosterCard } from './src/components/poster-card'
