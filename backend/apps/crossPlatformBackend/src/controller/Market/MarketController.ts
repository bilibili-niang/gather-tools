/**
 * Market 控制器（市场情报自动化 Workflow，需求 §7 / 附录 C.6）
 * 11 端点全 jwtMust + roleMust('admin')；Controller 不写 SQL（查询面全部走 MarketService）。
 * symbol/search 为 fundsuggest 后端代理（避免前端直连跨域+反爬，C.8 依赖）。
 * recognize / universe 为 P2 占位（字面 501，需求 §7 定稿；ResponseCode 枚举无 501 故用字面量）。
 */
import { Context } from 'koa'
import { body, middlewares, responses, routeConfig } from 'koa-swagger-decorator'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { ctxBody, ResponseCode } from '@/utils'
import { getErrorMessage } from '@/types/controller'
import MarketService from '@/service/Market/MarketService'
import { fetchFundSuggest, parseFundSuggest } from '@/service/Workflow/utils/marketParsers/eastmoney'
import { fetchTencentQuotes, parseTencentText } from '@/service/Workflow/utils/marketParsers/tencent'
import { MarketCommonRes, MarketListRes, MarketRunReq, SubscriptionPutReq } from './type'
import { normalizePositiveInt as normalizePage } from '@behind/common'

/** 已接入源清单（GET /api/market/quote/sources 静态 META，随 parser 注册面演进） */
const SOURCE_META = [
  { sourceKey: 'eastmoney', name: '东方财富', kind: 'quote', capabilities: ['quote', 'kline', 'fundNav', 'fundSuggest', 'fastNews'], tradeDateBasis: 'kline 末根 / f86(ut)' },
  { sourceKey: 'tencent', name: '腾讯行情', kind: 'quote', capabilities: ['quote'], tradeDateBasis: '时间列 YYYYMMDDHHMMSS' },
  { sourceKey: 'sina', name: '新浪行情', kind: 'quote', capabilities: ['quote'], tradeDateBasis: '日期列', requiresReferer: 'https://finance.sina.com.cn' },
  { sourceKey: 'fund', name: '东财基金', kind: 'quote', capabilities: ['fundNav', 'fundGz'], tradeDateBasis: 'FSRQ', requiresReferer: 'fundf10.eastmoney.com' },
  { sourceKey: 'cls', name: '财联社', kind: 'news', capabilities: ['telegraph'], sign: 'md5(sha1(sorted qs))' },
  { sourceKey: 'wallstreetcn', name: '华尔街见闻', kind: 'news', capabilities: ['lives'] },
  { sourceKey: 'jin10', name: '金十数据', kind: 'news', capabilities: ['flash'] },
  { sourceKey: 'sina7x24', name: '新浪 7×24', kind: 'news', capabilities: ['zhibo'] }
]

const service = new MarketService()

export class MarketController {
  @routeConfig({ method: 'get', path: '/market/quote/daily', summary: '行情列表（direction/symbol/source/dateFrom/dateTo + 分页）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketListRes)
  async quoteDaily(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await service.listQuotes({
        direction: q.direction,
        symbol: q.symbol,
        source: q.source,
        dateFrom: q.dateFrom,
        dateTo: q.dateTo,
        current: normalizePage(q.current, 1),
        size: normalizePage(q.size, 50)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '行情查询失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/quote/sources', summary: '已接入源清单（能力集/状态）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async quoteSources(ctx: Context) {
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: SOURCE_META })
  }

  @routeConfig({ method: 'get', path: '/market/news', summary: '新闻列表（全局；direction 可选=历史口径过滤，source + 分页）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketListRes)
  async news(ctx: Context) {
    try {
      const q = ctx.query as any
      // 2026-11-16 审查修复 #2b：新闻为全市场源、direction 是「首见来源」竞态产物
      // （DB 实证 97% 落 pan_market），方向过滤名存实亡——direction 改可选（缺省=全局），
      // 保留参数以兼容旧调用方；方向语义取舍见 .docs/11-16 实施记录。
      const data = await service.listNews(
        q.direction ? String(q.direction) : undefined,
        normalizePage(q.current, 1),
        normalizePage(q.size, 50),
        q.source ? String(q.source) : undefined
      )
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '新闻查询失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/outlook', summary: '研判列表（direction/dateRange + 分页，含 hit/actual）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketListRes)
  async outlook(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await service.listOutlooks(q.direction, normalizePage(q.current, 1), normalizePage(q.size, 20))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '研判查询失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/hit-stats', summary: '命中率统计 + 近 N 天逐轮时间线', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async hitStats(ctx: Context) {
    try {
      const q = ctx.query as any
      if (!q.direction) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'direction 必填', data: null })
        return
      }
      const days = Math.min(180, Math.max(7, Number(q.days) || 60))
      const data = await service.hitOverview(q.direction, days)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '统计查询失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/hit-stats/buckets', summary: '命中率分桶（action×conviction×direction + 随机基准）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async hitBuckets(ctx: Context) {
    try {
      const q = ctx.query as any
      if (!q.direction) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'direction 必填', data: null })
        return
      }
      const data = await service.hitBuckets(q.direction)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '分桶统计查询失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/subscription', summary: '订阅配置读取（cron_config KV，未配置返回默认骨架）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async getSubscription(ctx: Context) {
    try {
      const data = await service.getSubscription()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '读取失败', data: null })
    }
  }

  @routeConfig({ method: 'put', path: '/market/subscription', summary: '订阅配置更新（整对象覆盖）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(SubscriptionPutReq)
  @responses(MarketCommonRes)
  async putSubscription(ctx: Context) {
    try {
      const payload = ctx.parsed?.body as any
      await service.setSubscription(payload)
      const data = await service.getSubscription()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已保存', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.BAD_REQUEST, msg: getErrorMessage(e) || '保存失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/symbol/search', summary: '标的联想搜索（fundsuggest 后端代理）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async symbolSearch(ctx: Context) {
    try {
      const q = ctx.query as any
      const keyword = String(q.keyword ?? '').trim()
      if (!keyword) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'keyword 必填', data: null })
        return
      }
      const pageSize = Math.min(20, Math.max(1, Number(q.pageSize) || 10))
      const body = await fetchFundSuggest(keyword, pageSize)
      const candidates = parseFundSuggest(body)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: candidates })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `联想查询失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/events/summary', summary: '事件影响周期聚合（day/week/month/quarter/year，before 游标）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async eventSummary(ctx: Context) {
    try {
      const q = ctx.query as any
      const granularity = ['day', 'week', 'month', 'quarter', 'year'].includes(String(q.granularity))
        ? (String(q.granularity) as 'day' | 'week' | 'month' | 'quarter' | 'year')
        : 'day'
      const data = await service.summarizeEventImpacts(granularity, {
        before: q.before ? String(q.before) : undefined,
        limit: Math.min(100, Math.max(1, normalizePage(q.limit, 26)))
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `事件聚合失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/events', summary: '事件影响时间轴（分页，date/start-end/impact/direction 筛选）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async eventImpacts(ctx: Context) {
    try {
      const q = ctx.query as any
      const current = normalizePage(q.current, 1)
      const size = Math.min(100, Math.max(1, normalizePage(q.size, 50)))
      const result = await service.paginateEventImpacts(
        { current, size },
        {
          tradeDate: q.date ? String(q.date) : undefined,
          start: q.start ? String(q.start) : undefined,
          end: q.end ? String(q.end) : undefined,
          impact: q.impact ? String(q.impact) : undefined,
          direction: q.direction ? String(q.direction) : undefined,
          symbol: q.symbol ? String(q.symbol) : undefined
        }
      )
      // findAndCountAll（rows/count）转标准分页契约（§8.3 records/total/current/size）
      const data = {
        records: result.rows.map((r: any) => r.toJSON()),
        total: result.count,
        current,
        size
      }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `事件查询失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/events/:id/detail', summary: '事件详情弹窗（全行 + 关联原文联表）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async eventImpactDetail(ctx: Context) {
    try {
      const id = Number((ctx.params as any).id)
      if (!Number.isInteger(id) || id < 1) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'id 无效', data: null })
        return
      }
      const data = await service.getEventImpactDetail(id)
      if (!data) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '事件不存在', data: null })
        return
      }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `事件详情失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/symbol/quote', summary: '标的实时报价（腾讯批量，codes=sh588000,sz159915）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async symbolQuote(ctx: Context) {
    try {
      const q = ctx.query as any
      const codes = String(q.codes ?? '')
        .split(',')
        .map((s: string) => s.trim())
        .filter((s: string) => /^(sh|sz|bj)\d{6}$/i.test(s))
      if (!codes.length) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'codes 必填（sh588000,sz159915 形态）', data: null })
        return
      }
      const quotes = parseTencentText(await fetchTencentQuotes(codes), { direction: 'realtime' })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: 'ok',
        data: quotes.map(x => ({ symbol: x.symbol, name: x.symbolName, price: x.close, changePct: x.changePct, tradeDate: x.tradeDate }))
      })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `实时报价失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/symbol/:code/holdings', summary: '基金持仓穿透（季报前十大 + 持仓股当日行情）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async symbolHoldings(ctx: Context) {
    try {
      const { code } = ctx.params as any
      const data = await service.getFundHoldings(String(code ?? '').trim())
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `持仓查询失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/market/symbol/:code/history-stats', summary: '标的多区间涨跌统计（悬浮窗：近期/月/季/年/创立以来，东财日K全历史）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async symbolHistoryStats(ctx: Context) {
    try {
      const { code } = ctx.params as any
      const data = await service.getSymbolHistoryStats(String(code ?? '').trim())
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: `区间统计失败：${getErrorMessage(e)}`, data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/market/run', summary: '立即触发一轮采集（manual 不受互斥限制）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(MarketRunReq)
  @responses(MarketCommonRes)
  async run(ctx: Context) {
    try {
      const { directionKey, slot } = (ctx.parsed?.body ?? {}) as any
      const hour = new Date(Date.now() + 8 * 3600 * 1000).getUTCHours()
      const resolvedSlot: 'am' | 'pm' = slot === 'am' || slot === 'pm' ? slot : hour < 15 ? 'am' : 'pm'
      const data = directionKey
        ? { slot: resolvedSlot, results: [{ direction: directionKey, ok: true, detail: await service.runOnce(directionKey, resolvedSlot) }] }
        : await service.runAll(resolvedSlot)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已触发', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '触发失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/market/symbol/recognize', summary: '截图识别候选标的（P2 未实施占位）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async recognize(ctx: Context) {
    // 需求 §7：P2 截图识别，本阶段 501 占位（ResponseCode 枚举无 501，按文档用字面量）
    ctx.status = 501
    ctx.body = ctxBody({ success: false, code: 501, msg: '截图识别属 P2，本阶段未实施（先走联想搜索入池）', data: null })
  }

  @routeConfig({ method: 'get', path: '/market/universe', summary: '成分浏览（P2 未实施占位）', tags: ['市场情报'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(MarketCommonRes)
  async universe(ctx: Context) {
    ctx.status = 501
    ctx.body = ctxBody({ success: false, code: 501, msg: '成分浏览属 P2，本阶段未实施', data: null })
  }
}
