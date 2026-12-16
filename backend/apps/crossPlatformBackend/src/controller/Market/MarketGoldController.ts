/**
 * Market 黄金行情控制器（黄金行情监听 M1，.docs/11-12/黄金行情监听需求.md）
 *
 * 4 端点全 jwtMust + roleMust('admin')；Controller 不写 SQL，查询面全走 GoldService。
 * pull 为手动触发（工作流节点复用同一 service 方法）；news 路由 M4 随新闻过滤一起接入。
 */
import { Context } from 'koa'
import { middlewares, responses, routeConfig } from 'koa-swagger-decorator'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { ctxBody, ResponseCode } from '@/utils'
import { getErrorMessage } from '@/types/controller'
import GoldService from '@/service/Market/GoldService'
import { MarketCommonRes } from './type'
import { normalizePositiveInt as normalizePage } from '@behind/common'

const service = new GoldService()

export class MarketGoldController {
  /** 当日（默认最新交易日）全品种快照 */
  @routeConfig({ method: 'get', path: '/market/gold/quotes', summary: '黄金当日快照（上金所品种+银行口径，tradeDate 可选）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async quotes(ctx: Context) {
    try {
      const data = await service.listQuotes({ tradeDate: (ctx.query as any).tradeDate })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金快照成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金快照失败', data: null })
    }
  }

  /** 单品种历史序列（走势图） */
  @routeConfig({ method: 'get', path: '/market/gold/history', summary: '黄金历史序列（sourceId 必填 + 日期区间 + 分页）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async history(ctx: Context) {
    try {
      const q = ctx.query as any
      if (!q.sourceId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'sourceId 必填', data: null })
        return
      }
      const data = await service.history({
        sourceId: q.sourceId,
        dateFrom: q.dateFrom,
        dateTo: q.dateTo,
        current: normalizePage(q.current, 1),
        size: normalizePage(q.size, 60)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金历史成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金历史失败', data: null })
    }
  }

  /** 可用品种清单（走势图下拉） */
  @routeConfig({ method: 'get', path: '/market/gold/sources', summary: '黄金行情品种清单（sourceType+sourceId+名称）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async sources(ctx: Context) {
    try {
      const data = await service.historySources()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金品种成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金品种失败', data: null })
    }
  }

  /** 细粒度序列（走势四粒度）——granularity 非法直接 BAD_REQUEST，不静默回落 */
  @routeConfig({ method: 'get', path: '/market/gold/bars', summary: '黄金细粒度序列（day/hour/min5/minute K 线，barTime 升序）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async bars(ctx: Context) {
    try {
      const q = ctx.query as any
      if (!q.sourceId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'sourceId 必填', data: null })
        return
      }
      const granularity = q.granularity || 'hour'
      if (!['day', 'hour', 'min5', 'minute'].includes(granularity)) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'granularity 仅支持 day/hour/min5/minute', data: null })
        return
      }
      const data = await service.bars({
        sourceId: q.sourceId,
        granularity,
        dateFrom: q.dateFrom,
        dateTo: q.dateTo,
        size: normalizePage(q.size, 2000, 10000)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金细粒度序列成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金细粒度序列失败', data: null })
    }
  }

  /** 阈值事件分页 */
  @routeConfig({ method: 'get', path: '/market/gold/alerts', summary: '黄金阈值异动记录（分页）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async alerts(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await service.listAlerts({ current: normalizePage(q.current, 1), size: normalizePage(q.size, 20, 100) })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金告警成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金告警失败', data: null })
    }
  }

  /** 黄金新闻流（M4：market_news 关键词过滤，gold_news_keywords 可调） */
  @routeConfig({ method: 'get', path: '/market/gold/news', summary: '黄金新闻流（关键词过滤全源新闻，分页）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async news(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await service.goldNews({
        current: normalizePage(q.current, 1),
        size: normalizePage(q.size, 20, 100),
        tradeDate: q.tradeDate
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取黄金新闻成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取黄金新闻失败', data: null })
    }
  }

  /** 手动触发一轮抓取（工作流节点同一 service 方法） */
  @routeConfig({ method: 'post', path: '/market/gold/pull', summary: '手动抓取黄金行情（逐源入库+阈值判定）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async pull(ctx: Context) {
    try {
      const data = await service.pullAndSave()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '黄金行情抓取完成', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as any)?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '黄金行情抓取失败', data: null })
    }
  }
}
