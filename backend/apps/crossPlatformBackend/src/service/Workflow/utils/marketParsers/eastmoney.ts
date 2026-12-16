/**
 * 东方财富系 parser（一源一 parser，§9.3）：
 * - 实时行情 stock/get（带 ut，f86=unix 时间戳 → tradeDate 兜底路径）
 * - 日 K kline/get（末根自带日期 —— tradeDate 主路径，利率/指数 secid 均支持，S0 三轮-c 已验证）
 * - 基金联想 fundsuggest（标的池搜索，S0 四轮已采真实响应）
 * - 7×24 快讯 getFastNewsList（新闻兜底）
 * 证据样本：backend/.test/crossPlatformBackend/fixtures/market/em-*.json
 */
import {
  type NormalizedNews,
  type NormalizedQuote,
  MarketParseError,
  beijingDateFromUnix,
  clampTitle,
  parseBeijingDateTime,
  toNum
} from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
/** push2 通用 ut（S0 三轮-b 验证：带上后 f86 即 unix 时间戳） */
export const EM_UT = 'fa5fd1943c7b386f172d6893dbfba10b'

const getJson = async (url: string): Promise<any> => {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new MarketParseError(`EM 请求失败 HTTP ${res.status}：${url}`)
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer())))
}

// ---------- 实时行情 ----------

export async function fetchEmQuote(secid: string): Promise<any> {
  return getJson(
    `https://push2.eastmoney.com/api/qt/stock/get?secid=${secid}&ut=${EM_UT}&invt=2&fltt=2&fields=f43,f44,f45,f46,f47,f48,f57,f58,f60,f86,f170`
  )
}

/**
 * stock/get → 归一行情。ETF/股票字段齐全；利率（171.CNxx）/指数稀疏（仅 close/prevClose/changePct）。
 * volume 原始单位为手 → ×100 归一为股。
 */
export function parseEmQuote(body: any, opts: { direction: string; source?: string }): NormalizedQuote {
  const d = body?.data
  const close = toNum(d?.f43)
  if (!d || close === null || !d.f57) {
    throw new MarketParseError(`EM 行情缺核心字段（f43/f57，数据缺失或接口改版）：${JSON.stringify(d)?.slice(0, 120)}`)
  }
  const ts = toNum(d.f86)
  return {
    direction: opts.direction,
    symbol: String(d.f57),
    symbolName: d.f58 ?? null,
    source: opts.source ?? 'eastmoney',
    tradeDate: ts !== null ? beijingDateFromUnix(ts) : '',
    open: toNum(d.f46),
    high: toNum(d.f44),
    low: toNum(d.f45),
    close,
    prevClose: toNum(d.f60),
    changePct: toNum(d.f170),
    volume: toNum(d.f47) === null ? null : toNum(d.f47)! * 100,
    turnover: toNum(d.f48),
    extra: {}
  }
}

// ---------- 日 K 线 ----------

export async function fetchEmKline(secid: string, lmt = 2): Promise<any> {
  return getJson(
    `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f57,f58,f59,f60,f61&klt=101&fqt=1&end=20500101&lmt=${lmt}`
  )
}

/**
 * kline → 归一行情数组（每根 K 线一条）。
 * 列序（S0 em-kline-588000.json 实证，涨跌额/涨跌幅次序经 11-04 行数值反推验证）：
 * date,open,close,high,low,volume(手),turnover(元),振幅,[8]涨跌幅%,[9]涨跌额,换手。
 * prevClose：前一根 close，首根用 data.preKPrice；涨跌幅取列 8，缺列时按 prevClose 计算。
 */
export function parseEmKline(body: any, opts: { direction: string; source?: string }): NormalizedQuote[] {
  const d = body?.data
  if (!d || !Array.isArray(d.klines) || d.klines.length === 0) {
    throw new MarketParseError(`EM K 线无数据（${d?.code ?? '未知 secid'}）：接口改版或无此标的`)
  }
  const bars = d.klines.map((line: string) => {
    const p = line.split(',')
    if (p.length < 7 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0])) {
      throw new MarketParseError(`EM K 线行格式漂移：${line.slice(0, 60)}`)
    }
    return {
      date: p[0],
      open: toNum(p[1]),
      close: toNum(p[2]),
      high: toNum(p[3]),
      low: toNum(p[4]),
      volume: toNum(p[5]),
      turnover: toNum(p[6]),
      chgPct: p.length > 8 ? toNum(p[8]) : null
    }
  })
  return bars.map((b, i) => {
    const prevClose = i > 0 ? bars[i - 1].close : toNum(d.preKPrice)
    const changePct =
      b.chgPct ??
      (prevClose !== null && b.close !== null ? Math.round(((b.close - prevClose) / prevClose) * 1e6) / 1e4 : null)
    return {
      direction: opts.direction,
      symbol: String(d.code),
      symbolName: d.name ?? null,
      source: opts.source ?? 'eastmoney',
      tradeDate: b.date,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      prevClose,
      changePct,
      volume: b.volume === null ? null : b.volume * 100,
      turnover: b.turnover,
      extra: {}
    }
  })
}

// ---------- 基金联想（标的池搜索） ----------

export interface SymbolCandidate {
  code: string
  name: string
  company: string | null
  manager: string | null
  category: string | null
  jp: string | null
}

export async function fetchFundSuggest(key: string, pageSize = 10): Promise<any> {
  return getJson(
    `https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?key=${encodeURIComponent(key)}&m=1&pageIndex=0&pageSize=${pageSize}`
  )
}

/** 响应形态（S0 四轮 fundsuggest-kechuang50.json 实证）：{ErrCode, Datas:[{CODE,NAME,CATEGORYDESC,JP,FundBaseInfo:{FCODE,SHORTNAME,JJGS,JJJL}}]} */
export function parseFundSuggest(body: any): SymbolCandidate[] {
  if (body?.ErrCode !== 0 || !Array.isArray(body?.Datas)) {
    throw new MarketParseError(`fundsuggest 响应漂移：ErrCode/Datas 缺失（ErrCode=${body?.ErrCode}）`)
  }
  return body.Datas.map((d: any): SymbolCandidate => ({
    code: String(d.CODE ?? d.FundBaseInfo?.FCODE ?? ''),
    name: String(d.NAME ?? d.FundBaseInfo?.SHORTNAME ?? ''),
    company: d.FundBaseInfo?.JJGS ?? null,
    manager: d.FundBaseInfo?.JJJL ?? null,
    category: d.CATEGORYDESC ?? null,
    jp: d.JP ?? null
  })).filter(c => c.code && c.name)
}

// ---------- 7×24 快讯（新闻兜底） ----------

export async function fetchEmFastNews(limit = 20): Promise<any> {
  return getJson(
    `https://np-listapi.eastmoney.com/comm/web/getFastNewsList?client=web&biz=web_724&fastColumn=102&sortEnd=&pageSize=${limit}&req_trace=${Date.now()}`
  )
}

export function parseEmFastNews(body: any, opts: { direction: string }): NormalizedNews[] {
  const list = body?.data?.fastNewsList
  if (!Array.isArray(list)) throw new MarketParseError('EM 快讯响应漂移：fastNewsList 缺失')
  return list.map((it: any) => ({
    direction: opts.direction,
    source: 'eastmoney',
    title: clampTitle(String(it.title || it.summary || '')),
    summary: it.summary ?? null,
    url: null,
    publishedAt: parseBeijingDateTime(it.showTime),
    extra: { code: it.code ?? null }
  }))
}
