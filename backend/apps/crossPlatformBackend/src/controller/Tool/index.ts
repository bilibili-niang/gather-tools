import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { TranslateReqType, TranslateResType, IllegalLogListRes } from './type'
import { ctxBody, ResponseCode } from '@/utils'
import { paginationQuery } from '@/controller/common'
import { toolService } from '@/service/ToolService'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'

/**
 * 工具控制器
 * 只负责：接收请求、调用 Service、返回响应
 */
class ToolController {
  /**
   * 翻译
   */
  @routeConfig({
    method: 'post',
    path: '/tool/translate',
    summary: '翻译',
    tags: ['工具', '翻译'],
  })
  @middlewares([jwtMust])
  @body(TranslateReqType)
  @responses(TranslateResType)
  async translateWord(ctx: Context, args) {
    try {
      const { keyword } = args.body
      const res = await toolService.translate(keyword)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: `翻译一下`,
        data: res
      })
    } catch (e: any) {
      ctx.body = ctxBody({
        success: false,
        code: e?.code || ResponseCode.INTERNAL_ERROR,
        msg: e?.message || '翻译失败',
        data: null
      })
    }
  }

  /**
   * 汇率牌价（工具箱 currency-converter 数据源；公开接口，后端代发外部请求）
   */
  @routeConfig({
    method: 'get',
    path: '/tool/exchange-rates',
    summary: '汇率牌价（后端代理 ECB 日更数据）',
    tags: ['工具', '汇率'],
    request: {
      query: z.object({
        base: z.string().default('CNY').describe('基准货币 ISO 4217')
      })
    }
  })
  async getExchangeRates(ctx: Context) {
    try {
      const base = String((ctx.query as Record<string, string>).base || 'CNY')
      const res = await toolService.getExchangeRates(base)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取汇率成功',
        data: res
      })
    } catch (e: any) {
      ctx.body = ctxBody({
        success: false,
        code: e?.code || ResponseCode.INTERNAL_ERROR,
        msg: e?.message || '获取汇率失败',
        data: null
      })
    }
  }

  /**
   * 非法请求日志-分页查询
   */
  @routeConfig({
    method: 'get',
    path: '/tool/illegal-request/list',
    summary: '非法请求日志-分页查询',
    tags: ['工具', '系统日志'],
    request: {
      query: paginationQuery()
    }
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(IllegalLogListRes)
  async getIllegalRequestList(ctx: Context) {
    try {
      const { size, page, current } = ctx.parsed.query
      const pageNum = Number(current || page || 1)
      const res = await toolService.getIllegalRequestList(pageNum, Number(size))

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取非法请求日志成功',
        data: res
      })
    } catch (e: any) {
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '获取非法请求日志失败',
        data: null
      })
    }
  }
}

export {
  ToolController
}
