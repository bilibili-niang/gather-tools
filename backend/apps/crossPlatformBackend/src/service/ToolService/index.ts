import { illegalRequestRepository } from '@/repository/ToolRepository'
import { $transform } from '@/service/tool'
import { PaginationResult as CommonPaginationResult } from '@/types/common'
import { Model } from 'sequelize'
import { warn as logWarn } from '@/config/log4j'

/**
 * 翻译结果
 */
export interface TranslateResult {
  [key: string]: unknown
}

/**
 * 汇率结果（后端代理外部数据源，前端禁直连外网 —— AGENTS.md §17.14 / 需求 C8）
 */
export interface ExchangeRatesResult {
  base: string
  /** ISO 日期（数据源牌价日） */
  date: string
  rates: Record<string, number>
  /** 本地缓存命中时给出取数时间 */
  fetchedAt: string
}

/** frankfurter.dev 免费无 key 牌价（ECB 日更），内存缓存 1 小时 */
const RATES_CACHE_TTL = 60 * 60 * 1000
const ratesCache = new Map<string, { data: ExchangeRatesResult; at: number }>()

const SUPPORTED_BASES = new Set([
  'AUD', 'BGN', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EUR', 'GBP',
  'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'ISK', 'JPY', 'KRW', 'MXN', 'MYR',
  'NOK', 'NZD', 'PHP', 'PLN', 'RON', 'SEK', 'SGD', 'THB', 'TRY', 'USD', 'ZAR'
])

/**
 * 非法请求日志列表项
 */
export interface IllegalRequestListItem {
  id: string
  ip?: string
  url?: string
  method?: string
  headers?: string
  body?: string
  query?: string
  reason?: string
  createTime: string
}

/**
 * 分页结果（使用通用分页类型）
 */
export interface PaginationResult extends CommonPaginationResult<IllegalRequestListItem> {}

/**
 * 工具 Service
 * 处理工具相关的业务逻辑
 */
export class ToolService {
  /**
   * 翻译文本
   * @param keyword 要翻译的关键词
   * @returns 翻译结果
   */
  async translate(keyword: string): Promise<TranslateResult> {
    return await $transform(keyword)
  }

  /**
   * 汇率牌价（后端 Node 代发外部请求，内存缓存 1h）
   * @param base 基准货币（ISO 4217，如 CNY/USD）
   */
  async getExchangeRates(base: string): Promise<ExchangeRatesResult> {
    const normalized = base.trim().toUpperCase()
    if (!SUPPORTED_BASES.has(normalized)) {
      throw new Error(`不支持的基准货币：${normalized}（数据源为 ECB 牌价币种）`)
    }
    const cached = ratesCache.get(normalized)
    if (cached && Date.now() - cached.at < RATES_CACHE_TTL) {
      return { ...cached.data, fetchedAt: new Date(cached.at).toISOString() }
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const res = await fetch(`https://api.frankfurter.dev/v1/latest?base=${normalized}`, {
        signal: controller.signal,
        headers: { accept: 'application/json' }
      })
      if (!res.ok) throw new Error(`数据源响应 ${res.status}`)
      const json = (await res.json()) as { base: string; date: string; rates: Record<string, number> }
      const data: ExchangeRatesResult = {
        base: json.base,
        date: json.date,
        rates: json.rates,
        fetchedAt: new Date().toISOString()
      }
      ratesCache.set(normalized, { data, at: Date.now() })
      return data
    } catch (e) {
      logWarn('getExchangeRates 失败', { base: normalized, error: (e as Error).message })
      throw new Error(`汇率获取失败：${(e as Error).message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * 获取非法请求日志列表
   * @param page 当前页
   * @param size 每页大小
   * @returns 分页结果
   */
  async getIllegalRequestList(page: number, size: number): Promise<PaginationResult> {
    const result = await illegalRequestRepository.paginate(
      { current: page, size },
      { order: [['createdAt', 'DESC']] }
    )

    const rows: IllegalRequestListItem[] = result.records.map((row: Model) => {
      const plain = row.toJSON() as IllegalRequestListItem & { createdAt: string }
      return {
        id: plain.id,
        ip: plain.ip,
        url: plain.url,
        method: plain.method,
        headers: plain.headers,
        body: plain.body,
        query: plain.query,
        reason: plain.reason,
        createTime: plain.createdAt
      }
    })

    const pages = Math.ceil(result.total / size)

    return {
      records: rows,
      total: result.total,
      current: page,
      size,
      pages
    }
  }
}

export const toolService = new ToolService()
