/**
 * 市场宽度统计节点（2026-11-10 扩收录增强）
 *
 * 聚合全景方向（pan_market，Top 500 ETF）当日快照为可读统计文本，供 LLM 研判 prompt 注入
 * 「市场概览」段——500 条数据聚合成一段统计，信息量倍增而 token 几乎不涨（分层研判的增强侧）。
 * 聚合口径：库内最新 tradeDate 的该方向全部快照 → 涨跌家数 / 成交额合计 / 成交额 Top10 /
 * 涨幅与跌幅 Top10 / 主题关键词分组均值（ETF 名称命中即归组，可多组）。
 * 数据缺失（该方向当日无快照）→ NodeRunError fail fast，不产出空统计误导研判。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError } from '../types'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'

interface ThemeDef {
  key: string
  keywords: string[]
}

/** 主题关键词组（ETF 名称命中任一关键词即归组；一只可归多组） */
const THEMES: ThemeDef[] = [
  { key: '半导体/芯片', keywords: ['半导体', '芯片'] },
  { key: 'AI/人工智能', keywords: ['AI', '人工智能', '智能'] },
  { key: '软件/计算机', keywords: ['软件', '计算机', '信息技术'] },
  { key: '云计算/大数据', keywords: ['云计算', '大数据', '数字经济'] },
  { key: '通信/5G', keywords: ['通信', '5G'] },
  { key: '机器人', keywords: ['机器人'] },
  { key: '军工', keywords: ['军工', '国防'] },
  { key: '医药', keywords: ['医药', '医疗', '生物'] },
  { key: '新能源/光伏', keywords: ['新能源', '光伏', '电池'] },
  { key: '消费/白酒', keywords: ['消费', '白酒', '食品'] },
  { key: '证券/金融', keywords: ['证券', '金融', '银行'] },
  { key: '红利/低波', keywords: ['红利', '低波', '股息'] },
  { key: '国债/债券', keywords: ['国债', '债券', '债'] },
  { key: '创业板', keywords: ['创业板'] },
  { key: '科创', keywords: ['科创'] },
  { key: '恒生/港股', keywords: ['恒生', '港股', '港股通'] },
  { key: '美股/纳指', keywords: ['纳指', '标普', '美国', '美股'] }
]

const pct = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export const marketBreadthNode: NodeExecutor = {
  type: 'marketBreadth',
  name: '市场宽度统计',
  icon: 'BarChart3',
  group: 'data',
  outputHint: '{ stats, total, up, down, flat }',
  configSchema: [
    {
      key: 'direction',
      label: '聚合方向',
      type: 'text',
      defaultValue: 'pan_market',
      help: '缺省 pan_market 全景池；也可填 tech / bond_dividend_lowvol 聚合精选池'
    },
    {
      key: 'topN',
      label: '榜单条数',
      type: 'number',
      defaultValue: 10,
      help: '成交额榜 / 涨幅榜 / 跌幅榜各取前 N'
    }
  ],
  async run(ctx) {
    const direction = String(ctx.config.direction ?? 'pan_market').trim() || 'pan_market'
    const topN = Math.max(3, Math.min(Number(ctx.config.topN) || 10, 20))

    const latest = await MarketQuoteDaily.findOne({
      where: { direction } as any,
      order: [['tradeDate', 'DESC']],
      attributes: ['tradeDate'],
      raw: true
    })
    if (!latest) throw new NodeRunError(`市场宽度统计：方向 ${direction} 无任何行情快照（先跑一轮采集）`)
    const tradeDate = (latest as any).tradeDate as string

    const rows = (await MarketQuoteDaily.findAll({
      where: { direction, tradeDate } as any,
      attributes: ['symbol', 'symbolName', 'source', 'changePct', 'turnover'],
      raw: true
    })) as any[]
    if (!rows.length) throw new NodeRunError(`市场宽度统计：${direction} @ ${tradeDate} 无快照`)

    // 多源同标的取均值口径：先按 symbol 归并（changePct/turnover 取均值），避免源数影响家数
    const bySymbol = new Map<string, { name: string; changes: number[]; turnovers: number[] }>()
    for (const r of rows) {
      const key = String(r.symbol)
      const cur = bySymbol.get(key) ?? { name: String(r.symbolName ?? key), changes: [], turnovers: [] }
      const change = pct(r.changePct)
      const turnover = pct(r.turnover)
      if (change !== null) cur.changes.push(change)
      if (turnover !== null) cur.turnovers.push(turnover)
      bySymbol.set(key, cur)
    }
    const symbols = [...bySymbol.entries()].map(([code, v]) => ({
      code,
      name: v.name,
      change: v.changes.length ? v.changes.reduce((a, b) => a + b, 0) / v.changes.length : null,
      turnover: v.turnovers.length ? v.turnovers.reduce((a, b) => a + b, 0) / v.turnovers.length : null
    }))

    const up = symbols.filter(s => s.change !== null && s.change > 0).length
    const down = symbols.filter(s => s.change !== null && s.change < 0).length
    const flat = symbols.length - up - down
    const totalTurnover = symbols.reduce((a, s) => a + (s.turnover ?? 0), 0)

    const withChange = symbols.filter(s => s.change !== null).sort((a, b) => b.change! - a.change!)
    const gainers = withChange.slice(0, topN)
    const losers = withChange.slice(-topN).reverse()
    const byTurnover = symbols.filter(s => s.turnover !== null).sort((a, b) => b.turnover! - a.turnover!).slice(0, topN)

    const fmt = (s: { code: string; name: string; change: number | null; turnover: number | null }, showTurnover = false) =>
      `${s.code} ${s.name} ${s.change === null ? '--' : (s.change > 0 ? '+' : '') + s.change.toFixed(2) + '%'}${showTurnover && s.turnover !== null ? `（${(s.turnover / 1e8).toFixed(2)}亿）` : ''}`

    const lines: string[] = []
    lines.push(`全市场ETF宽度（${tradeDate}，${symbols.length} 只）：上涨 ${up} / 下跌 ${down} / 平 ${flat}，总成交额 ${(totalTurnover / 1e8).toFixed(0)} 亿`)
    lines.push(`成交额 Top${byTurnover.length}：${byTurnover.map(s => fmt(s, true)).join('；')}`)
    lines.push(`涨幅前${gainers.length}：${gainers.map(s => fmt(s)).join('；')}`)
    if (losers.length) lines.push(`跌幅前${losers.length}：${losers.map(s => fmt(s)).join('；')}`)

    const themeLines: string[] = []
    for (const theme of THEMES) {
      const hit = symbols.filter(s => theme.keywords.some(kw => s.name.includes(kw)) && s.change !== null)
      if (hit.length < 3) continue
      const avg = hit.reduce((a, s) => a + s.change!, 0) / hit.length
      themeLines.push(`${theme.key} ${avg > 0 ? '+' : ''}${avg.toFixed(2)}%（${hit.length}只）`)
    }
    if (themeLines.length) lines.push(`主题均值（红涨绿跌）：${themeLines.join('、')}`)

    return { stats: lines.join('\n'), total: symbols.length, up, down, flat, tradeDate }
  }
}
