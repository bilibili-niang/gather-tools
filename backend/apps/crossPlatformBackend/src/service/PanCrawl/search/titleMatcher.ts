/**
 * 标题匹配器（2026-09-04 方案 B 回灌）
 *
 * 背景：管线原富化链路（enrichByTitle 按搜索关键词查 TMDB 取 popularity 第一 +
 * decideShareTitle 全等锚点）持续产生错配标题（关键词"归来"→千金归来 2013）。
 * 本模块把 .temp/retile-by-tree.ts 经 183 条存量验证 5 轮的判定核回灌管线：
 *
 *   L1 文件名 IMDb ID（tt\\d{7,8}）/ {tmdbid=N} 直查 —— 终判
 *   L2 清洗名 + 年份 → TMDB search（movie+tv 各 top5；双池：带年→无年兜底）
 *   L3 bigram Dice（清洗名 vs [zh标题/原名/别名池]）取最大
 *       ≥0.75 采信 / 其余交还调用方走老链路
 *
 * 与 retile 脚本的差异（管线化改进）：
 *   - season 只从根名/一级目录提取，且范围型（"1-6季"/"全5季"）视为合集不加季标
 *     （retile 曾把合集误标"第6季"）
 *   - TMDB 请求层复用 TmdbMetaService.tmdbGet（凭据 cron_config tmdb_config、fixedIp
 *     直连 + DNS 回退、配置缓存单一来源——2026-09-04 工程化收敛，删本模块复制品）
 *   - 三级缓存（search/alt/detail），管线逐链接串行调用直接受益
 */

import type { FileTreeNode, TmdbMetaColumn } from '@/schema/share/Share'
import { tmdbMetaService, tmdbDetailToMeta, hasEffectiveSearchSignal } from '@/service/Share/TmdbMetaService'
import { detailOnlyLogger } from '@/config/log4j'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { dice } from '@/utils/textSimilarity'

const ADOPT_THRESHOLD = 0.75

export interface TitleMatchInput {
  /** probeShare 文件树（夸克/阿里），无树传 null */
  tree: FileTreeNode | null
  /** 盘内真实分享标题（probeShare.title），无传 null */
  realTitle: string | null
  /** 兜底标题（搜索结果标题），树与盘标题都无效时使用 */
  fallbackTitle: string
}

export interface TitleMatchResult {
  matched: boolean
  /** matched=true 时为完整 TMDB 元数据；false 时为 null */
  meta: TmdbMetaColumn | null
  /** matched=true 时为最终标题（tv 单季含" 第N季"后缀） */
  finalTitle: string | null
  /** 溯源：imdb-id / tmdbid / tree:query→via / real-title:... / fallback-title:... */
  basis: string
  sim: number
  /** 精确命中（q 与候选名清洗后全等）：二义仲裁时的强证据；subseq 兜底命中为 false */
  exact: boolean
}

// ---------- 清洗与相似度（retile v5 验证版） ----------

const VIDEO_EXT = /\.(mp4|mkv|avi|rmvb|rm|wmv|iso|mpg|mpeg|flv|mov|m2ts|ts|strm)$/i

/** 剥资源噪声：扩展名/括号组/@组名/画质编码标签/季集/防爬混淆字符；保留集中英数字 */
export function cleanName(raw: string): string {
  let s = raw
    .replace(VIDEO_EXT, '')
    .replace(/（[^（]*）|\([^()]*\)|【[^【]*】|\[[^\[\]]*\]/g, ' ')
    .replace(/[@@].*$/, '')
    .replace(/4k|8k|2k|2160p|1080[pi]|720p|480p|h\.?26[45]|x\.?26[45]|hevc|avc|web-?dl|webrip|blu-?ray|bdrip|hdr10?|dolby|dts(-hd)?|aac\d?(\.\d)?|flac|ac3|truehd|atmos|60帧|高清|超清|蓝光|原盘|无水印|完整版|全集|中字|双语|双字|官中|官译|国语|粤语|台配|简体|繁体|字幕|压制|内置|内嵌|内封|外挂|特效|典藏版|修复版|加长版|导演剪辑版|导演剪辑|末日版|纪念版|remux|remaster(ed)?|finale|end|top\s?\d+|编号|\d+资源|番外|特辑|圣诞|tmdb-?id|imdb/gi, ' ')
    .replace(/国英双音|国英双语|默认国音|多音轨|多字幕|音轨|配音|重置版?|重制版?|豪华中文版|豪华版|官方版|中文版|全dlc|打包|存档|系列|合集/g, ' ')
    .replace(/s\d{1,2}\s*e\d{1,3}|s\d{1,2}\s*[-~]\s*s?\d{1,2}|第[一二三四五六七八九十百\d]+[季部集]|season\s*\d{1,2}|\d{1,2}\s*[-~～]\s*\d{1,2}\s*季|\d+\s*季|\d{1,2}\s*[-~～]\s*\d{1,2}/gi, ' ')
    .replace(/\d{1,2}月\d{1,2}[日号]?/g, ' ')
    .replace(/(19|20)\d{2}/g, ' ')
    // 防爬混淆：汉字间夹单个拉丁字母（西x部s世l界）与装饰符号（一丨战丨再丨战）
    .replace(/(?<=\p{Script=Han})[a-z](?=\p{Script=Han})/giu, '')
    .replace(/[丨〓●★☆※■◆▲▼◎◇♦♠♣♥♪~·]+/g, ' ')
    .replace(/[^\p{Script=Han}A-Za-z0-9]+/gu, ' ')
  s = s.toLowerCase()
    // 平台/分类前缀孤立字母（H-黑镜 / Z 纸牌屋）与孤立季标（曼达洛人S01）、汉字后 OL 后缀
    .replace(/(?:^|\s)[a-z](?=\s|$)/g, ' ')
    .replace(/(?<![a-z0-9])s\d{1,2}(?![a-z0-9])/g, ' ')
    .replace(/(?<=\p{Script=Han})ol\b/gu, '')
  return s.replace(/\s+/g, ' ').trim()
}

/** bigram Dice 相似度 ∈ [0,1]（中文无分词场景）——2026-11-19 收敛至 utils 单源，保持既有 re-export 兼容 */
export { dice };

/** 子序列判定：a 的全部字符能否按序出现在 b 中（剥混淆字后的缺口匹配用） */
function isSubsequence(a: string, b: string): boolean {
  let i = 0
  for (const ch of b) {
    if (ch === a[i]) i += 1
    if (i === a.length) return true
  }
  return i === a.length
}

/** 清洗名的重试链分段（全串→首段→最长汉字段）；拉丁段须 ≥6 字符防短词误命中（house→豪斯医生） */
export function segments(cleaned: string): string[] {
  const parts = cleaned.split(' ').filter(p => (/^[\p{Script=Han}]+$/u.test(p) ? p.length >= 2 : p.length >= 6))
  const hanParts = parts.filter(p => /^[\p{Script=Han}]{2,}$/u.test(p))
  const longestHan = [...hanParts].sort((a, b) => b.length - a.length)[0]
  return [...new Set([cleaned, parts[0] || '', longestHan || ''].filter(p => p && p.length >= 2))]
}

/**
 * 多短剧合集识别（2026-12-11「短剧更新目录21→光速跑者21号」错绑教训）：
 * 目录名里有 ≥3 个「剧名 + N集」独立作品时，这是合集而非单部影视，
 * 禁止自动富化按单作品绑定（人工可通过手动匹配显式选择主作品）。
 * 季目录（第1季/Season 1）与单剧集目录都不命中，零误伤常规影视资源。
 */
export function isMultiWorkCollection(dirNames: readonly string[]): boolean {
  const works = new Set(
    (dirNames ?? []).filter(name => {
      const s = String(name ?? '')
      return /[\p{Script=Han}]{2,}/u.test(s) && /(?:\d{2,4}\s*集|第\s*\d{1,4}\s*集)/u.test(s)
    })
  )
  return works.size >= 3
}

function extractYear(names: string[]): number | null {
  for (const n of names) {
    for (const m of n.matchAll(/(19[2-9]\d|20[0-2]\d)/g)) {
      const y = Number(m[1])
      if (y >= 1920 && y <= 2027) return y
    }
  }
  return null
}

const CN_NUM: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }

/** 季提取：范围型（"1-6季"/"全5季"）视为合集返回 null；单一季返回季号。
 *  只对 rootName/一级目录名调用（深层文件名里的 S0x 会把合集误标成某一季） */
function extractSeason(shallowNames: string[]): number | null {
  for (const n of shallowNames) {
    if (/\d{1,2}\s*[-~～]\s*\d{1,2}\s*季|全\s*\d+\s*季|\d+\s*季\s*全/.test(n)) return null
  }
  for (const n of shallowNames) {
    let m = n.match(/S(\d{1,2})E\d{1,3}/i) || n.match(/season\s*(\d{1,2})/i)
    if (m) { const v = Number(m[1]); if (v >= 1 && v <= 50) return v }
    m = n.match(/第([一二三四五六七八九十]{1,3}|\d{1,2})季/)
    if (m) {
      const v = /^\d+$/.test(m[1]) ? Number(m[1]) : m[1].length === 1 ? CN_NUM[m[1]] : m[1] === '十' ? 10 : null
      if (v && v >= 1 && v <= 50) return v
    }
  }
  return null
}

// ---------- TMDB 请求层：复用 TmdbMetaService.tmdbGet（凭据/fixedIp/DNS回退单一来源） ----------

const tmdbGet = (apiPath: string, params: Record<string, string> = {}): Promise<any> =>
  tmdbMetaService.tmdbGet(apiPath, params)

// ---------- 检索与缓存 ----------

interface Candidate {
  id: number
  type: 'movie' | 'tv'
  zh: string
  original: string
  year: number | null
  popularity: number
}

const searchCache = new Map<string, Candidate[]>()
const altCache = new Map<string, string[]>()
const detailCache = new Map<string, any>()

async function searchCandidates(cleaned: string, year: number | null): Promise<Candidate[]> {
  const key = `${cleaned}|${year ?? ''}`
  const hit = searchCache.get(key)
  if (hit) return hit
  // 0922 T5.2：持久缓存（键带年份限定——搜索参数含 year，不同年结果不同）
  const dbKey = `${metaCacheKeys.query(cleaned)}|y${year ?? ''}`
  const dbHit = await metaCacheService.get('tmdb', dbKey)
  if (dbHit && Array.isArray((dbHit as any).candidates)) {
    const cands = (dbHit as any).candidates as Candidate[]
    searchCache.set(key, cands)
    return cands
  }
  const toCands = (json: any, type: 'movie' | 'tv'): Candidate[] =>
    (json?.results || []).slice(0, 5).map((r: any) => ({
      id: r.id,
      type,
      zh: r.title || r.name || '',
      original: r.original_title || r.original_name || '',
      year: Number((r.release_date || r.first_air_date || '').slice(0, 4)) || null,
      popularity: r.popularity ?? 0
    }))
  const params = (extra: Record<string, string> = {}) => ({ query: cleaned, language: 'zh-CN', ...extra })
  const [movie, tv] = await Promise.all([
    tmdbGet('/3/search/movie', year ? params({ year: String(year) }) : params()).catch(() => null),
    tmdbGet('/3/search/tv', year ? params({ first_air_date_year: String(year) }) : params()).catch(() => null)
  ])
  const cands = [...toCands(movie, 'movie'), ...toCands(tv, 'tv')]
  if (searchCache.size > 2000) searchCache.clear()
  searchCache.set(key, cands)
  // 0922 T5.2：搜索结果落持久缓存（空结果也缓存——避免同一 miss 标题反复打 API）
  if (cleaned) void metaCacheService.put('tmdb', dbKey, 'multi', { candidates: cands } as any)
  return cands
}

async function altTitles(c: Candidate): Promise<string[]> {
  const key = `${c.type}:${c.id}`
  const hit = altCache.get(key)
  if (hit) return hit
  const json = await tmdbGet(`/3/${c.type}/${c.id}/alternative_titles`, { language: 'zh-CN' }).catch(() => null)
  const list: string[] = json?.titles?.map((t: any) => t.title) || json?.results?.map((t: any) => t.title) || []
  if (altCache.size > 2000) altCache.clear()
  altCache.set(key, list)
  return list
}

async function fetchDetail(c: { id: number; type: 'movie' | 'tv' }): Promise<any> {
  const key = `${c.type}:${c.id}`
  const hit = detailCache.get(key)
  if (hit) return hit
  // 0922 T5.2：持久缓存（movie/tv ID 分属不同命名空间，键必须带 type）
  const dbKey = `id:${c.type}:${c.id}`
  const dbHit = await metaCacheService.get('tmdb', dbKey)
  if (dbHit) {
    detailCache.set(key, dbHit)
    return dbHit
  }
  const detail = await tmdbGet(`/3/${c.type}/${c.id}`, { language: 'zh-CN' })
  if (detailCache.size > 1000) detailCache.clear()
  detailCache.set(key, detail)
  // 0922 T5.2：详情落持久缓存
  if (detail) void metaCacheService.put('tmdb', dbKey, c.type, detail)
  return detail
}

// ---------- 树遍历 ----------

interface Collected { rootName: string | null; level1Names: string[]; videoNames: string[]; dirNames: string[]; allNames: string[] }

function collectTree(node: any, out: Collected, depth = 0): void {
  if (!node || typeof node.name !== 'string') return
  out.allNames.push(node.name)
  if (depth === 0) out.rootName = node.name
  if (depth === 1) out.level1Names.push(node.name)
  if (node.type === 'dir') out.dirNames.push(node.name)
  else if (VIDEO_EXT.test(node.name)) out.videoNames.push(node.name)
  if (Array.isArray(node.children)) for (const c of node.children) collectTree(c, out, depth + 1)
}

/** 主判定名优先级：盘内真实标题 > 树根名 > 首个视频文件名 > 目录名（清洗后非空者胜） */
function pickPrimary(realTitle: string | null, c: Collected): { raw: string; cleaned: string } | null {
  const candidates = [realTitle, c.rootName, ...c.videoNames, ...c.dirNames].filter(Boolean) as string[]
  for (const raw of candidates) {
    const cleaned = cleanName(raw)
    if (cleaned.length >= 2) return { raw, cleaned }
  }
  return null
}

// ---------- 主入口 ----------

/**
 * 文件树真相 × TMDB 官方条目匹配（管线入库时调用）。
 * 任何内部异常返回 null（调用方回退老链路 enrichByTitle + decideShareTitle），绝不阻塞入库。
 */
export async function matchTitle(input: TitleMatchInput): Promise<TitleMatchResult | null> {
  try {
    const collected: Collected = { rootName: null, level1Names: [], videoNames: [], dirNames: [], allNames: [] }
    if (input.tree) collectTree(input.tree, collected)

    const notMatched = (basis: string, sim = 0): TitleMatchResult =>
      ({ matched: false, meta: null, finalTitle: null, basis, sim, exact: false })

    // 合集闸门（12-11）：多个带集数的独立剧名目录时，不允许规则链挑其中一个剧去绑。
    // 必须放在 L1 ID 直查之前——合集里的 tt/tmdbid 标记同样不能代表整包资源身份。
    if (isMultiWorkCollection(collected.dirNames)) {
      detailOnlyLogger.info('[titleMatcher] 多短剧合集拒绝自动绑定（≥3 个带集数剧名目录）')
      return notMatched('multi-work-collection')
    }

    if (!collected.allNames.length && !input.realTitle) {
      return notMatched('no-signal')
    }
    const allNames = [...(input.realTitle ? [input.realTitle] : []), ...collected.allNames]
    const treeYear = extractYear(allNames)
    // 季判定只用浅层名（盘标题/根/一级目录），深层 S0x 文件夹会把合集误标
    const seasonNames = [input.realTitle, collected.rootName, ...collected.level1Names].filter(Boolean) as string[]

    // L1 ID 直查（终判）：IMDb tt 号 / {tmdbid=N} 标记
    const imdb = allNames.map(n => n.match(/tt(\d{7,8})/i)?.[1]).find(Boolean)
    const tmdbIdHit = allNames.map(n => n.match(/tmdb-?id[=\s:]*(\d{1,8})/i)?.[1]).find(Boolean)
    if (imdb) {
      const found = await tmdbGet('/3/find/' + imdb, { external_source: 'imdb_id', language: 'zh-CN' }).catch(() => null)
      const pick =
        found?.movie_results?.[0] ? { item: found.movie_results[0], type: 'movie' as const } :
        found?.tv_results?.[0] ? { item: found.tv_results[0], type: 'tv' as const } : null
      if (pick) {
        const detail = await fetchDetail({ id: pick.item.id, type: pick.type })
        return finishAdopt(detail, pick.type, seasonNames, `imdb-id:tt${imdb}`, 1)
      }
    } else if (tmdbIdHit) {
      const id = Number(tmdbIdHit)
      for (const type of ['movie', 'tv'] as const) {
        const detail = await tmdbGet(`/3/${type}/${id}`, { language: 'zh-CN' }).catch(() => null)
        if (detail?.id) return finishAdopt(detail, type, seasonNames, `tmdbid:${id}`, 1)
      }
    }

    // L2/L3：清洗名（盘标题 > 树根 > 视频/目录）逐段双池判定；树无效再试兜底标题
    // 二义消解：防爬混淆盘标题（Z.纸C屋→纸屋）可能精确命中同名但错误的条目，而人工搜索词
    // （fallback）更可信。先并行取两个判定，real-title 命中但与 fallback 命中不一致时，
    // 以 fallback 结果为准（fallback 与 real-title 清洗后不同才走这层）。
    const primary = pickPrimary(input.realTitle, collected)
    const fallbackCleaned = cleanName(input.fallbackTitle || '')
    const tryFallback = fallbackCleaned.length >= 2 && fallbackCleaned !== primary?.cleaned
    if (primary) {
      const [hit, fbHit] = await Promise.all([
        judge(primary.cleaned, treeYear, seasonNames, input.realTitle ? 'real-title' : 'tree'),
        tryFallback ? judge(fallbackCleaned, treeYear, seasonNames, 'fallback-title') : Promise.resolve(null),
      ])
      if (hit && fbHit && fbHit.finalTitle !== hit.finalTitle) {
        // 精确命中（q===候选名）是强证据：real-title 精确命中（如"钢铁森林"）优先于 fallback 命中；
        // real-title 只是 subseq 混淆兜底（Z.纸C屋→纸屋 精确撞名电影《纸屋》）时才让位 fallback
        if (!hit.exact && fbHit.exact) {
          detailOnlyLogger.info(`[titleMatcher] 二义消解: real-title「${hit.finalTitle}」(非精确) vs fallback「${fbHit.finalTitle}」(精确) → 采信 fallback`)
          return fbHit
        }
      }
      if (hit) return hit
    }
    if (tryFallback) {
      const hit = await judge(fallbackCleaned, treeYear, seasonNames, 'fallback-title')
      if (hit) return hit
    }
    return notMatched('no-confident-candidate')
  } catch (e: any) {
    detailOnlyLogger.warn(`[titleMatcher] 匹配异常降级老链路: ${e?.message?.slice(0, 100)}`)
    return null
  }
}

/** L2/L3 判定：重试链逐段（全串→首段→最长汉字段）× 双池（带年→无年）；≥0.75 采信，否则 null */
async function judge(cleaned: string, treeYear: number | null, seasonNames: string[], label: string): Promise<TitleMatchResult | null> {
  const seasonHint = extractSeason(seasonNames) !== null
  for (const q of segments(cleaned)) {
    // 有效性闸门复用 TmdbMetaService 的单一真源：纯数字目录号（"21"）、泛词、集数残渣
    // 均无片名区分度，送 TMDB 只会靠假名剥除后的残片/热度误命中（12-11 错绑根因）。
    if (!hasEffectiveSearchSignal(q)) {
      detailOnlyLogger.info(`[titleMatcher] 无有效搜索信号，跳过查询词「${q}」`)
      continue
    }
    const pools: Candidate[][] = []
    const yearHit = await searchCandidates(q, treeYear)
    if (yearHit.length) pools.push(yearHit)
    if (treeYear) {
      const bare = await searchCandidates(q, null)
      if (bare.length) pools.push(bare.filter(c => !yearHit.some(y => y.id === c.id && y.type === c.type)))
    }
    for (const cands of pools) {
      const scoreOne = async (c: Candidate, withAlt: boolean) => {
        const pool: Array<[string, string]> = [[cleanName(c.zh), 'zh'], [cleanName(c.original), 'original']]
        if (withAlt) for (const alt of await altTitles(c)) pool.push([cleanName(alt), 'alt'])
        let sim = 0
        let via = ''
        for (const [name, tag] of pool) {
          if (!name) continue
          let s = dice(q, name)
          // 精确命中奖励：q 与候选名清洗后全等时给满分类似置信（超越同分段高热度非精确条目，
          // 修"归来"→蜘蛛侠英雄归来 这类 pop 更高但名字非全等的错配）
          // 精确奖励同样要求 q 有语义长度：避免「アイシールド21 → 21」这类清洗残片
          // 与纯数字查询词全等时拿到满分类似置信。
          if (q === name && hasEffectiveSearchSignal(q)) s = 2
          // 混淆剥字兜底：防爬标题剥掉夹芯拉丁字母后 q 有字符缺口（Z.纸C屋→纸屋 vs 正主 纸钞屋），
          // bigram dice 会归零。改用「q 的字符是否按序都出现在 name 中」的子序列关系：
          // q 全部字符按序 ⊆ name 且长度差 ≤1（只剥 1 个混淆字）→ 视作命中
          if (s < ADOPT_THRESHOLD && q.length >= 2 && name.length - q.length <= 1 && name.length >= q.length && isSubsequence(q, name)) {
            s = 1
          }
          if (s > sim) { sim = s; via = `${tag}:${name}` }
        }
        if (treeYear && c.year && Math.abs(treeYear - c.year) >= 2) sim *= 0.7
        return { ...c, sim: Math.round(sim * 1000) / 1000, via }
      }
      let scored = (await Promise.all(cands.map(c => scoreOne(c, false))))
        .sort((a, b) => b.sim - a.sim || (seasonHint ? Number(b.type === 'tv') - Number(a.type === 'tv') : 0) || b.popularity - a.popularity)
      let best = scored[0]
      // 分数不足，或"树名带季却判成电影"（龙之家族→动画电影，正主是 tv 龙族）→ 拉别名池重算
      if (best && (best.sim < ADOPT_THRESHOLD || (seasonHint && best.type === 'movie'))) {
        scored = (await Promise.all(cands.map(c => scoreOne(c, true))))
          .sort((a, b) => b.sim - a.sim || (seasonHint ? Number(b.type === 'tv') - Number(a.type === 'tv') : 0) || b.popularity - a.popularity)
        best = scored[0]
      }
      if (best && best.sim >= ADOPT_THRESHOLD) {
        const detail = await fetchDetail(best)
        return finishAdopt(detail, best.type, seasonNames, `${label}:${q.slice(0, 20)}→${best.via}`, best.sim, q)
      }
    }
  }
  return null
}

/** 采信收尾：组 meta + 季标后缀（tv 且单一季且季号>1）；exactTitleSeq = q 与候选名清洗后是否全等 */
async function finishAdopt(detail: any, type: 'movie' | 'tv', seasonNames: string[], basis: string, sim: number, q = ''): Promise<TitleMatchResult> {
  const meta: TmdbMetaColumn = tmdbDetailToMeta(detail, type)
  const season = type === 'tv' ? extractSeason(seasonNames) : null
  const finalTitle = season && season > 1 ? `${meta.title} 第${season}季` : meta.title
  const bestCleaned = cleanName(meta.title)
  return { matched: true, meta, finalTitle, basis, sim, exact: !!q && q === bestCleaned }
}
