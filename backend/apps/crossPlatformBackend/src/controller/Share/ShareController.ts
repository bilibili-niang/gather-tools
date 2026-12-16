/**
 * Share Controller - 分享核心 CRUD + 列表 + 详情 + 我的发布 + 搜刮 + 后台管理
 *
 * Story: 1.5-controller-and-router + 2.1-2.5 + 5.x
 * Tags: ['资源分享']
 *
 * 2026-10-27 兼容桶：原单类 37 端点已按 C 端公开读/后台 CRUD/AI+刮削+元数据/图片反代
 * 拆为 4 个控制器（纯移动，方法体/装饰器/注释原样），本文件仅 re-export 兼容旧导入路径。
 */

export { SharePublicController } from './SharePublicController'
export { ShareAdminController } from './ShareAdminController'
export { ShareMetaAdminController } from './ShareMetaAdminController'
export { ShareImageProxyController } from './ShareImageProxyController'
