/**
 * ShareHealth Controller - 资源健康度日报查询（R11）
 *
 * 管理端两个只读接口：最新快照 + 趋势分页。
 * Tags: ['资源健康度']
 */

import { Context } from 'koa'
import { middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse, paginationData } from '@/controller/common'
import { shareHealthService } from '@/service/Share/ShareHealthService'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'

class ShareHealthController {
  @routeConfig({
    method: 'get',
    path: '/admin/share-health/latest',
    summary: '最新健康度快照（无快照时现场采集，persisted=false 表示未落库）',
    tags: ['资源健康度']
  })
  @responses(commonResponse({ data: z.object({ statDate: z.string(), metrics: z.any(), persisted: z.boolean() }) }))
  @middlewares([jwtMust, roleMust('admin')])
  async latest(ctx: Context) {
    try {
      const data = await shareHealthService.latest()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取最新快照成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取最新快照失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/admin/share-health/snapshots',
    summary: '健康度快照趋势分页（新 → 旧）',
    tags: ['资源健康度']
  })
  @responses(commonResponse({ data: paginationData(z.any(), true) }))
  @middlewares([jwtMust, roleMust('admin')])
  async snapshots(ctx: Context) {
    try {
      const q = ctx.query as any
      const current = Math.max(1, Math.floor(Number(q.current) || 1))
      const size = Math.min(100, Math.max(1, Math.floor(Number(q.size) || 20)))
      const statDateFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(q.statDateFrom || '')) ? q.statDateFrom : undefined
      const statDateTo = /^\d{4}-\d{2}-\d{2}$/.test(String(q.statDateTo || '')) ? q.statDateTo : undefined
      const data = await shareHealthService.listSnapshots(current, size, { statDateFrom, statDateTo })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取快照列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取快照列表失败', data: getErrorMessage(e) })
    }
  }

  /** 异常资源分页（缺口下钻清单，实时口径与快照指标一致） */
  @routeConfig({
    method: 'get',
    path: '/admin/share-health/abnormal-resources',
    summary: '异常资源分页（abnormalType=invalid|error|unchecked|liveNoTree|tmdbMissing|notFoundStale）',
    tags: ['资源健康度']
  })
  @responses(commonResponse({ data: paginationData() }))
  @middlewares([jwtMust, roleMust('admin')])
  async abnormalResources(ctx: Context) {
    try {
      const q = ctx.query as any
      const current = Math.max(1, Math.floor(Number(q.current) || 1))
      const size = Math.min(100, Math.max(1, Math.floor(Number(q.size) || 20)))
      const abnormalType = String(q.abnormalType || 'invalid')
      const platform = String(q.platform || '').trim() || undefined
      const keyword = String(q.keyword || '').trim() || undefined
      const data = await shareHealthService.listAbnormal(abnormalType, current, size, { platform, keyword })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取异常资源列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取异常资源列表失败', data: getErrorMessage(e) })
    }
  }
}

export default ShareHealthController
