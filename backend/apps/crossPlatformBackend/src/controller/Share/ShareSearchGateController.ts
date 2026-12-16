/**
 * 搜索闸门配置 Controller（2026-11-19 设置页入口）
 *
 * GET /api/admin/share/search-gates — 读闸门配置（绕缓存回源 + updatedAt）
 * PUT /api/admin/share/search-gates — 保存闸门配置（全量替换；保存后聚合缓存失效收敛）
 *
 * 闸门语义见 .docs/11-19/搜索闸门配置实施方案.md：
 * - requireHasTree=false：无树且无条目边的爬取资源进入 C 端公开搜索
 * - requireOnline=false：AI 审查下架/手动下架资源重新可见（高危，前端强警告）
 * - sourceTypes：追加 excel（人工收录行）进入公开列表
 */

import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import { shareSearchGateService } from '@/service/Share/ShareSearchGateService'

const SOURCE_TYPE_VALUES = ['crawl', 'import', 'excel'] as const

const SaveSearchGatesReq = z.object({
  requireHasTree: z.boolean().describe('hasTree 门槛：true=仅有树/MAGNET/有条目边资源可见（默认）；false=无树资源也进公开搜索'),
  requireOnline: z.boolean().describe('上架门槛：true=仅上架资源可见（默认）；false=下架资源也可见（高危）'),
  sourceTypes: z
    .array(z.enum(SOURCE_TYPE_VALUES))
    .min(1)
    .max(3)
    .describe('来源白名单：默认 crawl+import；可追加 excel（人工收录行进公开列表）')
})

class ShareSearchGateController {
  @routeConfig({
    method: 'get',
    path: '/admin/share/search-gates',
    summary: '读 C 端公开搜索闸门配置（绕缓存回源，含 updatedAt 与是否配置过）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      gates: SaveSearchGatesReq,
      updatedAt: z.string().nullable(),
      configured: z.boolean().describe('是否保存过配置（false=当前生效值为默认口径）')
    })
  }))
  async show(ctx: Context) {
    try {
      const { gates, updatedAt, configured } = await shareSearchGateService.getGatesWithMeta()
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取搜索闸门配置成功',
        data: { gates, updatedAt, configured }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取搜索闸门配置失败', data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/admin/share/search-gates',
    summary: '保存 C 端公开搜索闸门配置（全量替换；requireOnline=false 属高危放开）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(SaveSearchGatesReq)
  @responses(commonResponse({
    data: z.object({
      gates: SaveSearchGatesReq,
      updatedAt: z.string().nullable()
    })
  }))
  async save(ctx: Context) {
    try {
      const input = ctx.parsed?.body as { requireHasTree: boolean; requireOnline: boolean; sourceTypes: Array<'crawl' | 'import' | 'excel'> }
      const { gates, updatedAt } = await shareSearchGateService.saveGates(input)
      // 闸门变化影响 works 聚合快照（5 分钟 SWR）：主动失效，最坏一次重算时长收敛
      // （写路径失效先例：ShareItemService 删条目/下架同款 invalidateWorksCache）
      const { invalidateWorksCache } = await import('@/service/Share/shared/worksCache')
      invalidateWorksCache()
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '搜索闸门配置已保存',
        data: { gates, updatedAt }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '保存搜索闸门配置失败', data: null })
    }
  }
}

export { ShareSearchGateController }
