/**
 * Share 域控制器桶导出——router 统一从 `@/controller/Share` 导入
 * （2026-10-10 补齐：原 router 逐文件深路径导入 10 个控制器，与其它域 index.ts 惯例不一致）
 * 注意：service 层引用本域函数（如 invalidateSitemapCache）仍走具体文件深路径，勿经此桶（避免 service↔controller 循环依赖）
 */
// 2026-10-27 拆分：原 ShareController 拆为 4 个控制器，经 ./ShareController 兼容桶导出
export { SharePublicController, ShareAdminController, ShareMetaAdminController, ShareImageProxyController } from './ShareController'
export { ShareItemController } from './ShareItemController'
export { ShareWorkAdminController } from './ShareWorkAdminController'
export { ShareExcelImportController } from './ShareExcelImportController'
export { ShareLinkCheckController } from './ShareLinkCheckController'
export { ShareFileTreeController } from './ShareFileTreeController'
export { ShareTagController } from './ShareTagController'
export { QuarkPlayController } from './QuarkPlayController'
export { ShareSearchGateController } from './ShareSearchGateController'
export { default as ShareHealthController } from './ShareHealthController'
export { default as SeoSitemapController } from './SeoSitemapController'
export { default as ShareReportController } from './ShareReportController'
export { ShareReviewController } from './ShareReviewController'
