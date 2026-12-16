/**
 * 红果短剧元数据 Provider（2026-12-12，免费路线）
 *
 * 数据源：openhongguo Node SDK（Go→WASM，内置签名，无需 API Key / 无需签名服务）。
 * 方案与实测见 .docs/12-12/短剧元数据多源兜底接入方案.md §11：
 *   - 30 条真实 QUARK notFound 样本，强匹配 86.7%、有效命中 93.3%（对齐付费 API 87%）；
 *   - 内置签名当前可用，单条 search ~1.5s，0 报错 0 限流；
 *   - SDK 为纯 ESM + WASM 包，后端 CommonJS → 动态 import() 懒加载单例（启动不加载 wasm）。
 *
 * 契约复用：沿用 youku/googlebooks 的「字符串 ID → fnv1a32 → number + 完整 meta 写缓存反查」范式。
 *   - series_id（19 位超 long，超 JS 安全整数）不能直落 externalId，哈希后落 number；
 *   - 完整 meta + 原始 series_id 写 metaCache，fetchDetail 按 externalId 反查。
 *
 * 标题相似度守卫：SDK 搜索首条未必是目标剧（防爬字母污染标题 Z/G 前缀、同名混淆），
 * 命中阈值以下的候选直接丢弃（返回 null = 查无），宁缺勿错配。
 */
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem } from './types'
import type { TmdbMetaColumn } from '@/schema/share/Share'
import { BusinessError } from '@behind/utils'
import { fnv1a32 } from './fnv1a'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { cleanDisplayTitle } from '@/service/Share/shared/displayTitle'
import { hongguoCoverToR2 } from './hongguoCover'

const SOURCE = 'hongguo' as const
/** 命中相似度阈值：PoC 中 26/30 强匹配 ≥0.6，弱匹配 0.4~0.6 多为标题带符号差异（可接受），<0.4 多为错配 */
const MATCH_THRESHOLD = 0.45
/** SDK 单例（懒加载：CommonJS 下首次调用动态 import ESM+WASM，后续复用设备档案与 wasm 实例） */
type HongguoClient = {
  search: (q: string, opts?: any) => Promise<{ items?: any[]; has_more?: boolean }>
  getSeries: (id: string) => Promise<Record<string, any>>
}
let clientPromise: Promise<HongguoClient> | null = null

async function getClient(): Promise<HongguoClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const mod = await import('openhongguo')
      return (await mod.createClient({
        profile: mod.memoryProfileStore(),
        retryAttempts: 2,
        deviceResets: 2,
        timeoutMs: 20000
      })) as unknown as HongguoClient
    })().catch((err) => {
      clientPromise = null // 失败可重试
      throw err
    })
  }
  return clientPromise
}

/** 归一化编辑距离相似度（0~1，纯函数，与 PoC 同口径；短剧标题短，O(n*m) 开销可忽略） */
function similarity(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m || !n) return 0
  if (a === b) return 1
  const prev = new Array<number>(n + 1)
  const cur = new Array<number>(n + 1)
  for (let j = 0; j <= n; j += 1) prev[j] = j
  for (let i = 1; i <= m; i += 1) {
    cur[0] = i
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= n; j += 1) prev[j] = cur[j]
  }
  return 1 - prev[n] / Math.max(m, n)
}

/** SDK 搜索项 → 归一化结构 */
interface HGSearchItem {
  id: string
  title: string
  description: string
  coverUrl: string | null
  episodeCount: number | null
  heat: number | null
  genres: string[]
  year: number | null
}

function parseRowsGenres(rows: any): string[] {
  if (!Array.isArray(rows)) return []
  return rows
    .map((r) => String(r?.text ?? '').trim())
    .filter(Boolean)
    .slice(0, 8)
}

function toSearchItem(raw: Record<string, any>): HGSearchItem | null {
  const id = String(raw.id ?? raw.series_id ?? '').trim()
  const title = String(raw.title ?? raw.series_name ?? '').trim()
  if (!id || !title) return null
  return {
    id,
    title,
    description: String(raw.description ?? raw.series_intro ?? ''),
    coverUrl: String(raw.cover_url ?? raw.series_cover ?? '').trim() || null,
    episodeCount: raw.episode_count != null ? Number(raw.episode_count) : null,
    heat: raw.heat != null ? Number(raw.heat) : null,
    genres: parseRowsGenres(raw.rows),
    year: raw.created_at ? Number(String(raw.created_at).slice(0, 4)) || null : null
  }
}

function toMetaColumn(it: HGSearchItem): TmdbMetaColumn {
  return {
    tmdbId: fnv1a32(it.id),
    source: SOURCE,
    mediaType: 'tv',
    title: it.title,
    originalTitle: null,
    releaseDate: null,
    year: it.year,
    posterPath: it.coverUrl,
    backdropPath: null,
    overview: it.description,
    voteAverage: null,
    genres: it.genres,
    retrievedAt: new Date().toISOString()
  }
}

/** 归一化搜索结果项（供手动匹配弹窗渲染） */
function toMetaSearchResultItem(it: HGSearchItem): MetaSearchResultItem {
  return {
    externalId: fnv1a32(it.id),
    source: SOURCE,
    mediaType: 'tv',
    title: it.title,
    originalTitle: null,
    releaseDate: null,
    year: it.year,
    posterPath: it.coverUrl,
    overview: it.description,
    voteAverage: null,
    genres: it.genres
  }
}

export const hongguoProvider: MetaProvider = {
  source: SOURCE,

  async search(query: string, _type, _page: number): Promise<MetaSearchResult> {
    const clean = cleanDisplayTitle(query)
    if (!clean) return { results: [], totalResults: 0, totalPages: 1 }
    let raws: any[]
    try {
      const client = await getClient()
      const page = await client.search(clean, {})
      raws = page.items ?? []
    } catch (err: any) {
      // 单来源失败交给 searchAll / 刮削链的 per-source 降级
      throw new Error(`红果搜索请求失败: ${String(err?.message || err).slice(0, 120)}`)
    }

    // 相似度守卫：清洗查询词 vs SDK 标题，低于阈值丢弃（防字母污染题/同名错配）
    const kept: HGSearchItem[] = []
    for (const raw of raws) {
      const it = toSearchItem(raw)
      if (!it) continue
      if (similarity(clean, cleanDisplayTitle(it.title)) < MATCH_THRESHOLD) continue
      if (!kept.some((k) => k.id === it.id)) kept.push(it) // SDK 分页偶有重复条目
    }
    if (kept.length === 0) return { results: [], totalResults: 0, totalPages: 1 }

    // HEIC 封面服务端转 JPG 存 R2（浏览器解不了红果 HEVC HEIC，直连会裂图）。
    // 守卫之后再转，避免对将被丢弃的候选浪费下载；转码失败自动降级保留原 URL。
    await Promise.all(
      kept.map(async (it) => {
        it.coverUrl = await hongguoCoverToR2(it.coverUrl)
      })
    )

    const results = kept.map(toMetaSearchResultItem)
    // 完整 meta + 原始 series_id 写缓存供 fetchDetail 反查（Series 详情稍后 fetchDetail 时再取，避免搜索阶段多发请求）
    await Promise.all(
      kept.map((it) =>
        metaCacheService.put(SOURCE, metaCacheKeys.id(fnv1a32(it.id)), 'tv', {
          ...toMetaColumn(it),
          seriesId: it.id
        } as any)
      )
    )
    return { results, totalResults: results.length, totalPages: 1 }
  },

  async fetchDetail(externalId: number): Promise<TmdbMetaColumn> {
    // 先查缓存（search 阶段已写入基础 meta + seriesId）
    const hit = await metaCacheService.get(SOURCE, metaCacheKeys.id(externalId))
    const seriesId = String((hit as any)?.seriesId ?? '')
    if (!seriesId) {
      throw new BusinessError('红果信息缓存已过期，请重新搜索该剧集后再绑定', 400)
    }
    // 取详情补全（集数/简介/封面/热度/题材），失败则用缓存基础 meta 兜底
    let detail: Record<string, any> = {}
    try {
      const client = await getClient()
      detail = await client.getSeries(seriesId)
    } catch {
      // 详情失败不阻断绑定：用 search 阶段的基础 meta
    }
    // 详情 cover_url 同样是红果 HEIC 签名直链，写库前必须转 R2 JPG，否则详情页裂图（与 search 同口径）
    const detailCover = String(detail.cover_url ?? '').trim() || String(hit?.posterPath ?? '').trim() || null
    const coverUrl = await hongguoCoverToR2(detailCover)
    const base = toMetaColumn({
      id: seriesId,
      title: String(detail.title ?? hit?.title ?? ''),
      description: String(detail.description ?? hit?.overview ?? ''),
      coverUrl,
      episodeCount: detail.episode_count != null ? Number(detail.episode_count) : null,
      heat: detail.heat != null ? Number(detail.heat) : null,
      genres: parseRowsGenres(detail.rows).length ? parseRowsGenres(detail.rows) : (Array.isArray(hit?.genres) ? hit!.genres as string[] : []),
      year: hit?.year ? Number(hit.year) : null
    })
    // 刷新缓存（含更完整的详情）
    await metaCacheService.put(SOURCE, metaCacheKeys.id(externalId), 'tv', { ...base, seriesId } as any)
    return base
  }
}
