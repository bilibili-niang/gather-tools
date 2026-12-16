/**
 * 行情/新闻解析归一层（市场情报自动化 Workflow 需求 §9.3）
 *
 * 设计铁律：格式漂移抛可读 MarketParseError（改版征兆即时暴露），禁止静默错值（§9.4）。
 * 单位归一口径（跨源可比）：volume 一律「股」（东财/腾讯原始为手 ×100）、turnover 一律「元」（腾讯原始为万元 ×1e4）。
 * 时间口径：库内一律北京时间（db.ts 既有约定）；tradeDate 为 YYYY-MM-DD。
 */
export interface NormalizedQuote {
  direction: string
  symbol: string
  symbolName: string | null
  source: string
  /** 实际交易日 YYYY-MM-DD（数据源口径，非抓取日期） */
  tradeDate: string
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  prevClose: number | null
  /** 涨跌幅 % */
  changePct: number | null
  /** 股 */
  volume: number | null
  /** 元 */
  turnover: number | null
  extra: Record<string, unknown>
}

export interface NormalizedNews {
  direction: string
  source: string
  title: string
  summary: string | null
  url: string | null
  publishedAt: Date | null
  extra: Record<string, unknown>
}

/** 解析失败（数据缺失/格式漂移）——上层捕获后计入 sourceStatus，不中断整轮 */
export class MarketParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MarketParseError'
  }
}

/** 宽松转数字：''/'-'/undefined/null → null（利率/指数等稀疏字段常态） */
export const toNum = (v: unknown): number | null => {
  if (v === '' || v === null || v === undefined || v === '-') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** unix 秒 → 北京日期 YYYY-MM-DD（+8h 偏移后取 UTC 日期段） */
export const beijingDateFromUnix = (sec: number): string =>
  new Date(sec * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10)

/** 'YYYY-MM-DD HH:mm:ss'（北京墙钟）→ Date 时刻；无效返回 null */
export const parseBeijingDateTime = (s: string | null | undefined): Date | null => {
  if (!s) return null
  const d = new Date(s.replace(' ', 'T') + '+08:00')
  return Number.isNaN(d.getTime()) ? null : d
}

/** 标题截断（DB 列 255，留余量） */
export const clampTitle = (s: string, max = 250): string => s.trim().slice(0, max)

/** 标题指纹：去标点空白取前 24 字，跨源相似度判定的轻量实现 */
const titleKey = (s: string): string =>
  s.replace(/[\s【】〔〕\[\]（）()：:；;，,、。.！!？?~～"'"'«»“”‘’-]/g, '').slice(0, 24)

/**
 * 跨源新闻去重 + multi_source_confirmed 标记（§9.3）
 * 同指纹同源 → 只留首条；同指纹跨源 → 双方 extra.multiSourceConfirmed=true（LLM 加权依据）。
 */
export const dedupeNews = (items: NormalizedNews[]): NormalizedNews[] => {
  const byKey = new Map<string, NormalizedNews[]>()
  for (const it of items) {
    const k = titleKey(it.title)
    const list = byKey.get(k) ?? []
    list.push(it)
    byKey.set(k, list)
  }
  const out: NormalizedNews[] = []
  for (const list of byKey.values()) {
    if (list.length === 1) {
      out.push(list[0])
      continue
    }
    const sources = [...new Set(list.map(x => x.source))]
    if (sources.length === 1) {
      out.push(list[0])
    } else {
      for (const it of list) {
        it.extra = { ...it.extra, multiSourceConfirmed: true, matchedSources: sources }
        out.push(it)
      }
    }
  }
  return out
}
