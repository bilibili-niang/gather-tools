/**
 * RAWG Provider - 游戏元数据来源（2026-09-13）
 *
 * RAWG（rawg.io）是覆盖最全的游戏开放数据库（85 万+条目）：
 * - 免费档：key 免费，每月 20,000 次请求，无 key 注册即用
 * - key 申请：https://rawg.io/apidocs → 登录 → Get API Key
 * - key 配置：cron_config 表 rawg_config.apiKey（凭据单一数据源；env 兜底已于 2026-10-09 移除）
 *
 * ⚠️ 网络现状（2026-09-13 实测）：api.rawg.io 国内直连超时。与 Bangumi 同款解法：
 * 在 Cloudflare Workers 上建 api.rawg.io 反代，cron_config `rawg_config` 写 { host }
 * 即可切通，无需改代码。
 *
 * API：
 * - 搜索 GET /api/games?key=&search=&page_size=
 * - 详情 GET /api/games/{id}?key=
 * 输出归一化为 MetaSearchResultItem / TmdbMetaColumn，mediaType='game'。
 */
import { BusinessError } from '@behind/utils'
import { detailOnlyLogger } from '@/config/log4j'
import type { TmdbMetaColumn } from '@/schema/share/Share'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { makeCronConfigHost } from './cronConfigHost'
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem, MetaSearchType } from './types'
import { buildSignedHeaders } from './proxySigner'
import { httpJson, HttpJsonStatusError } from '@/utils/httpClient'

const OFFICIAL_HOST = 'https://api.rawg.io/api'
const CONFIG_KEY = 'rawg_config'
const REQUEST_TIMEOUT_MS = 15000

const configRepo = new CronConfigRepository()

// 反代域名解析收敛到共享工厂（2026-10-27 批次 3）；apiKey 独立读取仍走上方 configRepo
const { resolveHost } = makeCronConfigHost({ configKey: 'rawg_config', fallbackHost: OFFICIAL_HOST })

interface RawgGame {
  id: number
  name: string
  name_original?: string
  released?: string | null
  background_image?: string | null
  rating?: number | null
  description_raw?: string
  genres?: Array<{ name: string }>
}

/** 解析 key：单一数据源 cron_config rawg_config.apiKey（2026-10-09 移除 env RAWG_API_KEY 兜底，09-21 审查建议落地） */
async function resolveApiKey(): Promise<string> {
  const cfg = await configRepo.getJson<{ apiKey?: string }>(CONFIG_KEY, {})
  const key = cfg.apiKey
  if (!key) {
    throw new BusinessError('RAWG API key 未配置：请到 rawg.io/apidocs 免费申请，写入 cron_config rawg_config.apiKey', 400)
  }
  return key
}

async function rawgGet<T>(path: string, params: Record<string, string>): Promise<T> {
  const host = await resolveHost()
  const url = new URL(`${host}${path}`)
  url.searchParams.set('key', await resolveApiKey())
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)

  // 传输层换 httpJson（步骤 4 弹性加固），签名 headers 逻辑保持不变
  const signedHeaders = await buildSignedHeaders('GET', url.origin, url.pathname, url.searchParams)
  try {
    return await httpJson<T>(url.toString(), {
      headers: signedHeaders,
      timeoutMs: REQUEST_TIMEOUT_MS
    })
  } catch (e) {
    if (e instanceof HttpJsonStatusError) {
      if (e.status === 401) throw new BusinessError('RAWG API key 无效，请检查 cron_config rawg_config.apiKey 配置', 502)
      throw new BusinessError(`RAWG 接口异常（HTTP ${e.status}）`, 502)
    }
    // api.rawg.io 国内直连超时（2026-09-13 实测），给出可操作的指引而非裸 fetch failed
    throw new Error(
      `RAWG 上游不可达（${(e as Error).message}）。api.rawg.io 国内直连超时，请在 cron_config 的 rawg_config 配置反代 host`
    )
  }
}

/** 评分统一换算：RAWG rating 0~5 星 → 站内 10 分制 */
const toTenScale = (rating?: number | null) =>
  rating != null ? Math.round(rating * 2 * 10) / 10 : null

const _toMetaItem = (g: RawgGame): MetaSearchResultItem => ({
  externalId: g.id,
  source: 'game',
  mediaType: 'game',
  title: g.name,
  originalTitle: g.name_original ?? null,
  releaseDate: g.released ?? null,
  year: g.released ? Number(g.released.slice(0, 4)) || null : null,
  posterPath: g.background_image ?? null,
  overview: g.description_raw ?? '',
  voteAverage: toTenScale(g.rating),
  genres: (g.genres ?? []).map((x) => x.name)
})

export const gameProvider: MetaProvider = {
  source: 'game',

  async search(query: string, _type: MetaSearchType, page: number): Promise<MetaSearchResult> {
    const data = await rawgGet<{ results: RawgGame[]; count: number }>('/api/games', {
      search: query,
      page_size: '10',
      page: String(page)
    })
    const results: MetaSearchResultItem[] = (data.results ?? []).map((g) => ({
      externalId: g.id,
      source: 'game',
      mediaType: 'game',
      title: g.name,
      originalTitle: null,
      releaseDate: g.released ?? null,
      year: g.released ? Number(g.released.slice(0, 4)) || null : null,
      posterPath: g.background_image ?? null,
      overview: '',
      voteAverage: toTenScale(g.rating),
      genres: (g.genres ?? []).map((x) => x.name)
    }))
    return {
      results,
      totalResults: data.count ?? results.length,
      totalPages: Math.ceil((data.count ?? 0) / 10) || 1
    }
  },

  async fetchDetail(externalId: number): Promise<TmdbMetaColumn> {
    const g = await rawgGet<RawgGame>(`/api/games/${externalId}`, {})
    const year = g.released ? Number(g.released.slice(0, 4)) || null : null
    detailOnlyLogger.trace(`[GameProvider] RAWG 详情 ${externalId} → ${g.name}`)
    return {
      tmdbId: g.id,
      source: 'game',
      mediaType: 'game',
      title: g.name,
      originalTitle: g.name_original ?? null,
      releaseDate: g.released ?? null,
      year,
      posterPath: g.background_image ?? null,
      backdropPath: null,
      overview: g.description_raw ?? '',
      voteAverage: toTenScale(g.rating),
      genres: (g.genres ?? []).map((x) => x.name),
      retrievedAt: new Date().toISOString()
    }
  }
}
