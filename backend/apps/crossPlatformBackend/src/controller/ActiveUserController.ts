/**
 * 真人活跃看板 Controller（方案 .docs/12-03/真人活跃看板方案.md）
 *
 * 只读统计接口：DAU/WAU/MAU + 近 N 天逐日趋势。
 * 仅管理员可见，且不返回任何 userId（只出聚合计数，保护隐私）。
 */
import { Context } from 'koa'
import { middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { getErrorMessage } from '@/types/controller'
import { activeUserService } from '@/service/ActiveUserService'

const ActiveOverviewRes = commonResponse({
  data: z.object({
    dau: z.number().describe('今日去重真人活跃数'),
    wau: z.number().describe('近 7 自然日去重真人活跃数'),
    mau: z.number().describe('近 30 自然日去重真人活跃数'),
    totalActiveUsers: z.number().describe('查询窗口内去重真人总数'),
    daily: z.array(z.object({
      date: z.string().describe('YYYY-MM-DD 北京时间'),
      dau: z.number().describe('当日跨表去重活跃数'),
      play: z.number().describe('当日播放行为活跃数'),
      interaction: z.number().describe('当日点赞/收藏/评论活跃数')
    })).describe('逐日趋势')
  })
})

class ActiveUserController {
  @routeConfig({
    method: 'get',
    path: '/admin/active-users/overview',
    summary: '真人活跃看板：DAU/WAU/MAU + 近 N 天逐日趋势',
    tags: ['真人活跃']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(ActiveOverviewRes)
  async overview(ctx: Context) {
    try {
      const q = ctx.query as { days?: string }
      const days = Math.min(90, Math.max(7, Number(q.days) || 30))
      const data = await activeUserService.overview(days)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '真人活跃统计查询失败',
        data: null
      })
    }
  }
}

export { ActiveUserController }
