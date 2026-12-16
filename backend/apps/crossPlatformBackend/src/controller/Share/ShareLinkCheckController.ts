/**
 * Share 链接健康检测 Controller
 *
 * POST /share/link-check — 管理端手动触发网盘链接有效性检测（异步任务）
 * 检测结果写回 share.linkStatus / linkCheckedAt / linkCheckReason（不触碰运营状态 status）
 * 立即返回 jobId；逐条进度经 /ws/realtime 推送：
 *   share:link-check:{jobId}:progress — 每条检测完成
 *   share:link-check:{jobId}:finished — 任务结束，负载为完整汇总
 * 订阅需 share:manage 权限（见 main.ts authorizeSubscription）
 */

import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import { shareLinkCheckService } from '@/service/Share/ShareLinkCheckService'

/** 触发链接检测请求 Body */
export const TriggerLinkCheckReq = z.object({
  ids: z.array(z.string()).optional().describe('精确指定资源 ID 列表（优先于 scope，用于单条复检）'),
  scope: z.enum(['pending', 'all']).optional().describe('检测范围：pending=未检测+检测异常重试（默认），all=全量复检'),
  limit: z.coerce.number().int().min(1).max(100).optional().describe('单次检测上限，默认 20，最大 100（配合列表页 100/页全选）')
})

class ShareLinkCheckController {
  @routeConfig({
    method: 'post',
    path: '/share/link-check',
    summary: '手动触发网盘链接有效性检测（异步任务，进度经 WS 推送）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(TriggerLinkCheckReq)
  @responses(commonResponse({
    data: z.object({
      jobId: z.string().describe('检测任务 ID（空字符串 = 没有待检测条目）'),
      total: z.number().int().describe('本次检测条数'),
      reused: z.boolean().describe('是否复用了正在运行的任务')
    })
  }))
  async trigger(ctx: Context) {
    try {
      const data = ctx.parsed?.body as any
      const start = await shareLinkCheckService.startJob({
        ids: data.ids,
        scope: data.scope,
        limit: data.limit,
        // 消息盒子（0925）：任务开始/结束回执投递给触发人
        userId: String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      })
      const msg = start.reused
        ? '已有检测任务进行中，已复用该任务'
        : start.jobId
          ? `已开始检测 ${start.total} 条链接`
          : '没有待检测的链接'
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg,
        data: start
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '链接检测失败',
        data: null
      })
    }
  }
}

export { ShareLinkCheckController }
