import { Context } from 'koa'
import { body, middlewares, ParsedArgs, responses, routeConfig } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { seoCronService, SeoEngine } from '@/service/SeoCronService'
import { seoCronAuth } from '@/middleware/seoCronAuth'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import {
  CronTriggerQuery,
  ICronTriggerQuery,
  ManualPushReq,
  IManualPushReq,
  PushLogListQuery,
  IPushLogListQuery,
  CreateUrlReq,
  ICreateUrlReq,
  CronTriggerRes,
  PushLogListRes
} from './type'
import { headerParams } from '@/controller/common/queryType'

/**
 * SEO 模块控制器
 *
 * 仅负责：接收请求 → 调 Service/Repository → 返回响应
 * 严格禁止：在 Controller 写 SQL 或业务逻辑
 *
 * 路由一览：
 * - GET  /seo/cron-trigger   Vercel Cron 入口（X-Secret 鉴权）
 * - POST /seo/push           管理后台手动触发
 * - GET  /seo/log            推送日志列表（分页）
 * - POST /seo/url-list       添加待推送 URL
 *
 * 注：seoCronService / SeoRepository 由其他 Agent 实现，本文件只 import 不实现。
 */
class SeoController {
  /**
   * Cron 触发推送（Vercel Function 入口）
   * 鉴权：X-Secret 中间件
   */
  @routeConfig({
    method: 'get',
    path: '/seo/cron-trigger',
    summary: 'Cron 触发 SEO 推送',
    tags: ['SEO'],
    description: '由 Vercel Cron 定时调用，鉴权 Header X-Secret 与 env SEO_PUSH_SECRET 严格匹配',
    request: {
      headers: headerParams(),
      query: CronTriggerQuery
    }
  })
  @middlewares([seoCronAuth])
  @responses(CronTriggerRes)
  async cronTrigger(ctx: Context, args: ParsedArgs<ICronTriggerQuery>) {
    try {
      // type=all 时全部引擎都推；否则只推指定引擎（google_sitemap 已移出默认——端点废弃恒 fail）
      const engines: SeoEngine[] =
        args.query.type === 'all'
          ? ['bing', 'indexnow', 'yandex', 'baidu']
          : [args.query.type as SeoEngine]

      const result = await seoCronService.runCronPush('cron', engines)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: 'cron 推送完成',
        data: result
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.SEO_PUSH_ERROR,
        msg: error.message || '推送失败',
        data: null
      })
    }
  }

  /**
   * 手动触发推送（管理后台用）
   * 鉴权：本阶段暂不强制（注释保留，便于后续接入 jwtMust + permissionMust）
   */
  @routeConfig({
    method: 'post',
    path: '/seo/push',
    summary: '手动触发推送',
    tags: ['SEO'],
    description: '管理后台一键推送按钮调用，可指定引擎子集；body.engines 为空时推全部'
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(ManualPushReq)
  async manualPush(ctx: Context, args: ParsedArgs<IManualPushReq>) {
    try {
      const engines: SeoEngine[] =
        args.body.engines && args.body.engines.length > 0
          ? args.body.engines
          : ['bing', 'indexnow', 'yandex', 'baidu']

      const result = await seoCronService.runCronPush('manual', engines)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '推送完成',
        data: result
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.SEO_PUSH_ERROR,
        msg: error.message || '推送失败',
        data: null
      })
    }
  }

  /**
   * 获取推送日志（分页列表）
   * 鉴权：双 Token（中间件待接入）
   */
  @routeConfig({
    method: 'get',
    path: '/seo/log',
    summary: '获取推送日志列表',
    tags: ['SEO'],
    request: {
      headers: headerParams(),
      query: PushLogListQuery
    }
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(PushLogListRes)
  async getPushLogList(ctx: Context, args: ParsedArgs<IPushLogListQuery>) {
    try {
      const result = await seoCronService.findPushLogList(args.query.current, args.query.size, {
        engine: args.query.engine,
        triggerType: args.query.triggerType
      })

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询成功',
        data: result
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '查询失败',
        data: null
      })
    }
  }

  /**
   * 添加 URL 到待推送列表
   * 鉴权：admin 角色（中间件待接入）
   */
  @routeConfig({
    method: 'post',
    path: '/seo/url-list',
    summary: '添加待推送 URL',
    tags: ['SEO'],
    description: '添加一条 URL 到 seo_url_list 表（若已存在则更新 source）',
    request: {
      headers: headerParams()
    }
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(CreateUrlReq)
  async createUrl(ctx: Context, args: ParsedArgs<ICreateUrlReq>) {
    try {
      const url = await seoCronService.upsertUrl(args.body.url, args.body.source)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: 'URL 添加成功',
        data: url
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '添加失败',
        data: null
      })
    }
  }
}

export { SeoController }