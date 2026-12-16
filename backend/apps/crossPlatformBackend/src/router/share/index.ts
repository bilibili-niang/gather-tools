/**
 * Share Router - 装载 Share Controller（核心 CRUD + 标签 + 链接健康检测 + 条目管理）
 *
 * Story: 1.5-controller-and-router
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import {
  SharePublicController,
  ShareAdminController,
  ShareMetaAdminController,
  ShareImageProxyController,
  ShareItemController,
  ShareWorkAdminController,
  ShareExcelImportController,
  ShareReviewController,
  ShareLinkCheckController,
  ShareFileTreeController,
  ShareTagController,
  ShareHealthController,
  SeoSitemapController,
  QuarkPlayController,
  ShareSearchGateController,
  ShareReportController
} from '@/controller/Share'


const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()

// 2026-10-27 拆分：原 ShareController（37 端点）拆为 4 个控制器，逐一 applyRoute（路由 path/tag 零变化）
router.applyRoute(SharePublicController)
router.applyRoute(ShareAdminController)
router.applyRoute(ShareMetaAdminController)
router.applyRoute(ShareImageProxyController)
router.applyRoute(ShareLinkCheckController)
router.applyRoute(ShareTagController)
router.applyRoute(ShareHealthController)
router.applyRoute(SeoSitemapController)
router.applyRoute(ShareFileTreeController)
// 夸克播放 cookie 配置（设置页读写入口）
router.applyRoute(QuarkPlayController)
// 搜索闸门配置（设置页读写入口，控制 C 端公开搜索口径）
router.applyRoute(ShareSearchGateController)
router.applyRoute(ShareReportController)
// 内容条目管理后台（share_item 零管理接口补齐：编辑/隐藏/合并/删除/解绑）
router.applyRoute(ShareItemController)
// 作品管理后台（share_work 一行一部作品：列表/详情/编辑，含隐藏作品）
router.applyRoute(ShareWorkAdminController)
// Excel 资源清单导入（预览 + 异步导入，需求 .docs/09-28/Excel导入资源功能需求.md）
router.applyRoute(ShareExcelImportController)
// 资源审查队列（无效/无树候选：summary/list，复检与删除复用既有接口）
router.applyRoute(ShareReviewController)

export default router
