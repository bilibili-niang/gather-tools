/**
 * 行情全源并采节点（市场情报自动化 Workflow，需求 §5/§9.3/附录 C.3）
 *
 * 全源并采互不阻塞：p-limit 并发、单源失败记入 sourceStatus 不中断整轮（§11 边界）。
 * eastmoney 源策略：kline 末根为主（tradeDate 可靠，§9.3 定稿），同日实时 quote 覆盖 close/changePct/量额（盘中时效）。
 * 超时由 parser 内 AbortSignal.timeout 兜底（15~20s），腾讯源实测 3.2s 偏慢已单独放宽。
 * 输出：{ quotes, sourceStatus, okCount, failCount }
 */
import pLimit from 'p-limit'
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { interpolateText } from '../utils/template'
import { fetchEmKline, fetchEmQuote, parseEmKline, parseEmQuote } from '../utils/marketParsers/eastmoney'
import { fetchTencentQuotes, parseTencentText } from '../utils/marketParsers/tencent'
import { fetchSinaQuotes, parseSinaText } from '../utils/marketParsers/sina'
import { fetchFundNav, parseFundNav } from '../utils/marketParsers/fund'
import { type NormalizedQuote, MarketParseError } from '../utils/marketParsers/normalize'
import MarketService from '@/service/Market/MarketService'

/** 单源配置形态（sources textarea JSON 数组的一项） */
interface MarketSourceDef {
  source: string
  /** eastmoney：push2 secid（如 1.588000 / 2.H30269 / 171.CN10Y） */
  secids?: string[]
  /** tencent / sina：带交易所前缀代码（如 sh588000） */
  codes?: string[]
  /** fund：基金代码（如 110022） */
}

export const marketPullNode: NodeExecutor = {
  type: 'marketPull',
  name: '行情全源并采',
  icon: 'TrendingUp',
  group: 'data',
  outputHint: '{ quotes, sourceStatus, okCount, failCount }',
  configSchema: [
    {
      key: 'direction',
      label: '方向 key',
      type: 'text',
      required: true,
      placeholder: '{{run.directionKey}}',
      help: 'tech | bond_dividend_lowvol（订阅配置里的 directionKey，支持 {{引用}}）'
    },
    {
      key: 'sources',
      label: '源配置',
      type: 'textarea',
      help: 'JSON 数组，形态：\n[{"source":"eastmoney","secids":["1.588000"]},\n {"source":"tencent","codes":["sh588000"]},\n {"source":"sina","codes":["sh588000"]},\n {"source":"fund","codes":["110022"]}]。\nuseSubscription=true 时忽略本配置，运行时读订阅配置对应方向的 quoteSources'
    },
    {
      key: 'useSubscription',
      label: '动态读订阅配置',
      type: 'boolean',
      defaultValue: false,
      help: 'true=运行时读订阅配置该方向的 quoteSources（标的池变更立即生效，无需改画布）；false=用静态 sources JSON'
    },
    { key: 'concurrency', label: '源并发上限', type: 'number', defaultValue: 2, help: 'p-limit，礼貌抓取建议 2~3' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['direction'])
    const direction = interpolateText(String(ctx.config.direction), ctx.vars).trim()
    if (!direction) throw new NodeRunError('方向 key 解析后为空（检查 {{引用}} 是否命中）')

    let sourceDefs: MarketSourceDef[]
    if (ctx.config.useSubscription === true) {
      // 动态口径：标的池/关注清单变更后下一轮采集即生效（2026-11-10 移动端加关注需求）
      const sub = await new MarketService().getSubscription()
      const dir = sub.directions.find(d => d.key === direction)
      sourceDefs = (dir?.quoteSources ?? []) as MarketSourceDef[]
      if (!Array.isArray(sourceDefs) || sourceDefs.length === 0) {
        throw new NodeRunError(`订阅配置方向 ${direction} 无 quoteSources（先在标的池页配置源清单）`)
      }
    } else {
      requireConfig(ctx, ['sources'])
      const sourcesRaw = interpolateText(String(ctx.config.sources), ctx.vars)
      try {
        sourceDefs = JSON.parse(sourcesRaw)
      } catch {
        throw new NodeRunError(`源配置不是合法 JSON：${sourcesRaw.slice(0, 120)}`)
      }
    }
    if (!Array.isArray(sourceDefs) || sourceDefs.length === 0) {
      throw new NodeRunError('源配置必须为非空 JSON 数组')
    }
    const concurrency = Math.max(1, Math.min(Number(ctx.config.concurrency) || 2, 5))
    const limit = pLimit(concurrency)
    const quotes: NormalizedQuote[] = []
    const sourceStatus: Record<string, string> = {}

    const pullOne = async (def: MarketSourceDef): Promise<void> => {
      const key = String(def.source ?? '').trim()
      if (!key) {
        sourceStatus.unknown = 'failed:源配置缺少 source 字段'
        return
      }
      try {
        let pulled: NormalizedQuote[]
        if (key === 'eastmoney') {
          pulled = []
          for (const secid of def.secids ?? []) {
            const bars = parseEmKline(await fetchEmKline(secid, 2), { direction })
            const latest = bars[bars.length - 1]
            // 实时 quote 仅作同日 freshness 覆盖；失败不影响 kline 主数据（§9.3 双路径）
            try {
              const rt = parseEmQuote(await fetchEmQuote(secid), { direction })
              if (rt.tradeDate && rt.tradeDate === latest.tradeDate) {
                latest.close = rt.close ?? latest.close
                latest.changePct = rt.changePct ?? latest.changePct
                latest.volume = rt.volume ?? latest.volume
                latest.turnover = rt.turnover ?? latest.turnover
                latest.prevClose = rt.prevClose ?? latest.prevClose
              }
            } catch {
              /* 实时补充失败不致命 */
            }
            pulled.push(latest)
          }
        } else if (key === 'tencent') {
          pulled = parseTencentText(await fetchTencentQuotes(def.codes ?? []), { direction })
        } else if (key === 'sina') {
          pulled = parseSinaText(await fetchSinaQuotes(def.codes ?? []), { direction })
        } else if (key === 'fund') {
          pulled = []
          for (const code of def.codes ?? []) {
            pulled.push(parseFundNav(await fetchFundNav(code), { direction, symbol: code }))
          }
        } else {
          throw new NodeRunError(`未知行情源：${key}（已注册：eastmoney/tencent/sina/fund）`)
        }
        quotes.push(...pulled)
        sourceStatus[key] = 'ok'
      } catch (e) {
        const msg = e instanceof MarketParseError || e instanceof NodeRunError ? e.message : e instanceof Error ? e.message : String(e)
        sourceStatus[key] = `failed:${msg.slice(0, 160)}`
      }
    }

    await Promise.all(sourceDefs.map(def => limit(() => pullOne(def))))
    const okCount = Object.values(sourceStatus).filter(s => s === 'ok').length
    return { quotes, sourceStatus, okCount, failCount: sourceDefs.length - okCount }
  }
}
