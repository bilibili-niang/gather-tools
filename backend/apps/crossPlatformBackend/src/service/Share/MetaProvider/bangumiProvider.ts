/**
 * bangumiProvider - Bangumi (bgm.tv) 条目元数据 Provider（2026-09-09 多来源改造新增）
 *
 * 动漫/三次元条目的中文元数据源，补 TMDB 对 ACG 内容（OVA/剧场版/特典/中文别名）收录不足：
 * - 完全免费无 key，匿名即可读；官方拒绝默认 UA，必须带自定义 User-Agent
 * - 搜索 POST /v0/search/subjects（filter type：2=动画 6=三次元）
 * - 详情 GET /v0/subjects/:id（含 rating.score / tags / infobox）
 * - 海报 lain.bgm.tv 与 API 同域封锁，完整 URL 由前端直连或未来随反代域名走
 *
 * ⚠️ 网络现状（2026-09-09 实测）：bgm.tv 全域被 GFW 封锁（大陆公共 DNS 缓存被污染 + 真实 IP
 * TCP 全端口超时），本地与腾讯云生产均无法直连。上游域名走 cron_config `bangumi_config`
 * （{ host }），在 Cloudflare Workers 上建 api.bgm.tv 反代（如 bgm.fight4beauty.com）后
 * PUT 配置即可切通，无需改代码。
 */
import { detailOnlyLogger } from '@/config/log4j'
import type { TmdbCreditCast, TmdbCreditCrew, TmdbCredits, TmdbMetaColumn } from '@/schema/share/Share'
import { buildCredits, isCompanyRelation, mapJob, parseRuntimeText, splitMultiValue } from './creditAdapter'
import { makeCronConfigHost } from './cronConfigHost'
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem } from './types'
import { buildSignedHeaders } from './proxySigner'
import { httpJson, HttpJsonStatusError } from '@/utils/httpClient'

/** 官方上游（国内被封锁，仅作缺省值） */
const OFFICIAL_HOST = 'https://api.bgm.tv'
/** Bangumi 要求自定义 UA（默认 UA/空 UA 会被拒绝） */
const USER_AGENT = 'superutils-share-admin/1.0'
const REQUEST_TIMEOUT_MS = 15000
/** 搜索过滤：1=书籍（漫画/轻小说，2026-10-09 书籍匹配解锁）2=动画 6=三次元（真人剧/电影） */
const SEARCH_SUBJECT_TYPES = [1, 2, 6]
const SEARCH_PAGE_SIZE = 20

// 反代域名解析收敛到共享工厂（2026-10-27 批次 3）
const { resolveHost, setHostCache } = makeCronConfigHost({ configKey: 'bangumi_config', fallbackHost: OFFICIAL_HOST })

/** 写入反代域名（供后续管理端配置接口调用；进程内立即生效） */
export function setBangumiHostCache(host: string): void {
  setHostCache(host)
}

/** Bangumi 条目（v0 接口字段，搜索与详情共用子集） */
interface BangumiSubject {
  id: number
  name: string
  name_cn?: string | null
  date?: string | null
  images?: { large?: string; common?: string; medium?: string } | null
  summary?: string
  rating?: { score?: number } | null
  platform?: string | null
  type?: number
  tags?: Array<{ name: string; count?: number }>
  /** 官方信息框（时长/语言/制片国家等文本键值；2026-12-10 演职员补全需求开始解析） */
  infobox?: Array<{ key?: string; value?: string | Array<{ k?: string; v?: string }> }>
}

/** GET /v0/subjects/:id/persons 条目（制作人员：relation=导演/脚本/原作…） */
interface BangumiPerson {
  id: number
  name: string
  relation?: string
  career?: string[]
  images?: { large?: string; medium?: string; grid?: string } | null
}

/** GET /v0/subjects/:id/characters 条目（角色 + 声优 actors） */
interface BangumiCharacter {
  id: number
  name: string
  relation?: string
  images?: { large?: string; medium?: string; grid?: string } | null
  actors?: Array<{ id?: number; name?: string; images?: { large?: string; medium?: string; grid?: string } | null }>
}

async function bangumiRequest(method: 'get' | 'post', path: string, body?: unknown): Promise<any> {
  const host = await resolveHost()
  const httpMethod = method === 'post' ? 'POST' : 'GET'
  // 反代签名只覆盖 method/path/query/ts（POST body 不签——TLS 保护 + Worker 必原样转发）
  const signedHeaders = await buildSignedHeaders(httpMethod, host, path, new URLSearchParams())
  try {
    // 传输层换 httpJson（步骤 4 弹性加固），自定义 UA/签名头原样透传
    return await httpJson<any>(`${host}${path}`, {
      method: httpMethod,
      headers: { accept: 'application/json', 'content-type': 'application/json', 'user-agent': USER_AGENT, ...signedHeaders },
      body: method === 'post' ? JSON.stringify(body ?? {}) : undefined,
      timeoutMs: REQUEST_TIMEOUT_MS
    })
  } catch (e) {
    // 上游有响应的状态错误（4xx/5xx）直抛，避免误导向反代配置指引
    if (e instanceof HttpJsonStatusError) throw e
    // bgm.tv 国内被 GFW 封锁（2026-09-09 实测），直连必失败；给出可操作的指引而非裸 fetch failed
    throw new Error(
      `Bangumi 上游不可达（${(e as Error).message}）。bgm.tv 国内被封锁，请在 cron_config 的 bangumi_config 配置反代 host`
    )
  }
}

/** mediaType 归一：bgm type=1（书籍：漫画/轻小说/公式书等）→ book（先行判定——书名含「剧场版」
 *  等关键词也不得误判影视）；其余按 剧场版/映画/电影 关键词判 movie，剩余（TV/OVA/Web/三次元）归 tv */
function detectMediaType(subject: BangumiSubject): 'movie' | 'tv' | 'book' {
  if (subject.type === 1) return 'book'
  return /剧场版|映画|电影|movie/i.test(`${subject.platform || ''} ${subject.name_cn || ''} ${subject.name}`)
    ? 'movie'
    : 'tv'
}

/** 官方信息框取文本：兼容 value 为字符串 / [{k,v}] / [{v}] 三种形态，多值用「、」拼接 */
function infoboxText(subject: BangumiSubject, keys: string[]): string | null {
  const item = (subject.infobox || []).find((i) => keys.includes(String(i.key ?? '').trim()))
  if (!item) return null
  const value = item.value
  if (typeof value === 'string') return value.trim() || null
  if (Array.isArray(value)) {
    const texts = value.map((v) => String(v?.v ?? v?.k ?? '').trim()).filter(Boolean)
    return texts.length ? texts.join('、') : null
  }
  return null
}

/**
 * Bangumi 详情 → 演职员/片长/语言/地区（2026-12-10，B 方案）
 *
 * 数据源是 Bangumi 自己的结构化接口，不走跨源查 TMDB：
 * - persons（relation=导演/脚本/原作/音乐…）→ crew
 * - characters 的 actors（声优/演员）→ cast（角色名作为 character）
 * - infobox 的 时长/语言/制片国家·地区 → runtime/spokenLanguages/originCountries
 * 两个子接口任一失败都只降级（少演职员，不影响主元数据），避免整条富化失败。
 */
function buildCreditsFromBangumi(
  subject: BangumiSubject,
  persons: BangumiPerson[],
  characters: BangumiCharacter[]
): TmdbCredits | null {
  const crew: TmdbCreditCrew[] = []
  for (const p of persons) {
    const name = String(p?.name ?? '').trim()
    // 制作公司不是自然人：跳过，避免「动画制作：京都动画」这种错位条目
    if (!name || isCompanyRelation(p?.relation ?? '')) continue
    const mapped = mapJob('bangumi', p.relation ?? '')
    crew.push({
      id: Number(p.id) || 0,
      name,
      job: mapped.job,
      department: mapped.department,
      profilePath: rewriteImageHost(p.images?.large || p.images?.medium || p.images?.grid || null)
    })
  }
  const cast: TmdbCreditCast[] = []
  characters.forEach((c, index) => {
    const actor = c?.actors?.[0]
    const actorName = String(actor?.name ?? '').trim()
    if (!actorName) return
    cast.push({
      id: Number(actor.id) || 0,
      name: actorName,
      character: String(c?.name ?? '').trim(),
      profilePath: rewriteImageHost(actor?.images?.large || actor?.images?.medium || actor?.images?.grid || null),
      order: index
    })
  })
  return buildCredits(cast, crew)
}

function toMeta(
  subject: BangumiSubject,
  fallbackTitle = '',
  persons: BangumiPerson[] = [],
  characters: BangumiCharacter[] = []
): TmdbMetaColumn {
  const releaseDate = subject.date || null
  const runtime = parseRuntimeText(infoboxText(subject, ['时长', '片长', '播放时长', '每集时长']))
  const languages = splitMultiValue(infoboxText(subject, ['语言']))
  const countries = splitMultiValue(infoboxText(subject, ['制片国家/地区', '制片国家', '国家/地区']))
  return {
    tmdbId: subject.id,
    source: 'bangumi',
    mediaType: detectMediaType(subject),
    title: subject.name_cn || subject.name || fallbackTitle,
    originalTitle: subject.name_cn ? subject.name : null,
    releaseDate,
    year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    posterPath: rewriteImageHost(subject.images?.large || subject.images?.common || subject.images?.medium || null),
    backdropPath: null,
    overview: subject.summary || '',
    voteAverage: subject.rating?.score ?? null,
    genres: (subject.tags || []).slice(0, 4).map(t => t.name),
    runtime,
    spokenLanguages: languages.length ? languages : null,
    originCountry: countries.length ? countries : null,
    credits: buildCreditsFromBangumi(subject, persons, characters),
    retrievedAt: new Date().toISOString()
  }
}

function toSearchItem(subject: BangumiSubject): MetaSearchResultItem {
  const releaseDate = subject.date || null
  return {
    externalId: subject.id,
    source: 'bangumi',
    mediaType: detectMediaType(subject),
    title: subject.name_cn || subject.name || '',
    originalTitle: subject.name_cn ? subject.name : null,
    releaseDate,
    year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    posterPath: rewriteImageHost(subject.images?.large || subject.images?.common || subject.images?.medium || null),
    overview: subject.summary || '',
    voteAverage: subject.rating?.score ?? null,
    genres: (subject.tags || []).slice(0, 4).map(t => t.name)
  }
}

/**
 * 替换 bangumi 图片域 lain.bgm.tv → lain.fight4beauty.com（§5.2 落地，2026-09-21）
 *
 * API 走 bgm 反代已通，但**图片 CDN 域 lain.bgm.tv**仍是被墙域——前端 `<img>` 直连会裂图。
 * bgm-proxy Worker 已扩展 HOST_UPSTREAM 支持 lain.fight4beauty.com 主机名分流到 lain.bgm.tv；
 * provider 在出口处把 posterPath/backdropPath 域名改写，前端即可走反代加载图片。
 *
 * 改写策略：
 * - **host 边界正则**：要求 `lain.bgm.tv` 前为 `/` 或 `:`（host 起始或协议分隔），
 *   后跟 host 结束符 `/` `?` `#` 或字符串结尾——避免 `lain.bgm.tv.attacker.com` 这类
 *   子串误替换
 * - null 透传
 * - 已替换的不重复替换（幂等：第二次调用 no-op，因 lookahead 不再匹配）
 */
export function rewriteImageHost(url: string | null | undefined): string | null {
  if (!url) return null
  // ([/:])lain\.bgm\.tv(?=[/?#]|$) — 前边界 `/` 或 `:`（host 前缀），后边界 lookahead
  return url.replace(/([/:])lain\.bgm\.tv(?=[/?#]|$)/g, '$1lain.fight4beauty.com')
}

export const bangumiProvider: MetaProvider = {
  source: 'bangumi',

  async search(query, _type, page): Promise<MetaSearchResult> {
    const data = await bangumiRequest('post', '/v0/search/subjects', {
      keyword: query,
      filter: { type: SEARCH_SUBJECT_TYPES },
      limit: SEARCH_PAGE_SIZE,
      offset: (Math.max(1, page) - 1) * SEARCH_PAGE_SIZE
    })
    const subjects: BangumiSubject[] = data.data || []
    const total: number = data.total || 0
    detailOnlyLogger.debug(`[bangumiProvider] 搜索 "${query}" page=${page} → ${subjects.length}/${total}`)
    return {
      results: subjects.map(toSearchItem),
      totalResults: total,
      totalPages: Math.ceil(total / SEARCH_PAGE_SIZE)
    }
  },

  async fetchDetail(externalId, _type): Promise<TmdbMetaColumn> {
    const subject: BangumiSubject = await bangumiRequest('get', `/v0/subjects/${externalId}`)
    // 演职员/语言/时长走 Bangumi 原生接口（2026-12-10）：persons 制作人员、characters 角色+声优。
    // 子接口失败只降级（少演职员），不让整条富化失败——主元数据已经拿到了
    const [persons, characters] = await Promise.all([
      bangumiRequest('get', `/v0/subjects/${externalId}/persons`).catch((e) => {
        detailOnlyLogger.warn(`[bangumiProvider] persons 拉取失败 id=${externalId}: ${(e as Error).message}`)
        return [] as BangumiPerson[]
      }),
      bangumiRequest('get', `/v0/subjects/${externalId}/characters`).catch((e) => {
        detailOnlyLogger.warn(`[bangumiProvider] characters 拉取失败 id=${externalId}: ${(e as Error).message}`)
        return [] as BangumiCharacter[]
      })
    ])
    return toMeta(
      subject,
      '',
      Array.isArray(persons) ? (persons as BangumiPerson[]) : [],
      Array.isArray(characters) ? (characters as BangumiCharacter[]) : []
    )
  }
}
