/**
 * works 作品清单元数据富化（自 AiReviewService 抽出，2026-09-15 代码审查化共用）
 *
 * AI/代码双引擎产出 works（tree 证据名）后，按 kind 路由（AI 资源类型清洗 M2，.docs/09-20）：
 *   - 影视/游戏（movie/tv/game）→ TMDB 搜索补全 tmdbId/海报/年份/评分/简介/季级信息
 *   - 非影视（book/comic/software/course/music/other）→ 不查外部 API（领域 Provider M3 接入），
 *     直接落规则判定结构（真实 kind + cleanTitle + sizeHint），由 FilmService 发伪 ID 建 film 行，
 *     前端按 mediaType 分级为纯文本内容说明（信息不丢失，不再伪造 movie）
 * 与 works 平级聚合 actors/tags 搜索关键词。
 */
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { enrichByTitleMultiSource } from '@/service/Share/MetaProvider/multiSourceEnrich'
import { normalizeMediaType } from '@/service/Share/FilmService'
import { searchBookMeta } from '@/service/Share/MetaProvider/googlebooksProvider'
import { searchDoubanBookMeta } from '@/service/Share/MetaProvider/doubanMetaProvider'
import { gameProvider } from '@/service/Share/MetaProvider/gameProvider'
import { cleanName, dice } from '@/service/PanCrawl/search/titleMatcher'
import { cleanSearchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'
import { parseCnNumber } from '@/service/Share/CodeReview/works'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { resolveWorkKindByTree, type TreeContentKind } from './treeKind'
import { workEvidencePaths } from '@/service/Share/shared/workEvidence'

/** TMDB 富化间隔（防外网限速） */
const TMDB_ENRICH_GAP_MS = 300

/** 可走 TMDB 搜索的 kind（其余 kind 直接落规则判定结构） */
const META_MATCHABLE_KINDS = new Set(['movie', 'tv', 'game'])

/** works 基础字段拼装（notFoundWork/ruleWorkItem 共用：识别证据与季集信息透传 + 时间戳；0923 冗杂清理） */
function baseWorkItem(w: Record<string, any>): Record<string, any> {
  return {
    aiTitle: w.title,
    evidence: w.evidence ?? null,
    evidencePaths: workEvidencePaths(w),
    sizeHint: w.sizeHint ?? null,
    seasonNumber: w.seasonNumber ?? null,
    seasons: w.seasons ?? null,
    episodes: w.episodes ?? null,
    retrievedAt: new Date().toISOString()
  }
}

/**
 * 作品识别名 → 外部搜索查询词（2026-12-02 特殊符号识别失真治理）
 *
 * 背景：LLM 输出的 works.title 常是带装饰符/防爬插入字母/零宽字符/扩展名的文件名原文，
 * 直接送 TMDB 必 miss。此处统一做三件事：
 *   1. 删零宽与格式字符（ U+200B~U+200F / U+2060 / U+FEFF）：必须删除而非替换为空格，
 *      否则「纸\u200B钞\u200D屋」会被切成 3 个 token，bigram 相似度断崖下降。
 *   2. 复用 PanCrawl 验证过的 cleanName 剥画质/季集/装饰符/汉字间插入字母。
 *   3. 清洗结果过短（汉字<2 且无≥4 位拉丁词）时用分享标题兜底——比如文件名「Zte五 4K.mp4」
 *      清洗后只剩「zte五」，但分享标题「抓特务」是准确片名。
 * 原始 queryTitle 仍由调用方保留，用于「第N部 / ：副标题 / 季」等模式提取。
 */
export function normalizeWorkQueryTitle(raw: string, fallback = ''): string {
  const stripFormat = (s: string) => String(s ?? '').replace(/[\u200B-\u200F\u2060\uFEFF]/gu, '')
  // cleanName 的防爬规则会剥掉「汉字间单个拉丁字母」，对「哆啦A梦」这类合法片名是误伤；
  // 用重复字母占位穿过清洗，结束后还原（2026-12-02 真实未识别样本发现）。
  const protect = (s: string) => stripFormat(s).replace(/哆啦A梦/giu, '哆啦AAA梦')
  const restore = (s: string) => s.replace(/哆啦aaa梦/giu, '哆啦A梦')
  // cleanName 把装饰符替换成空格（「鬼灭★之刃」→「鬼灭 之刃」），汉字间空白要粘回去
  const joinHan = (s: string) => s.replace(/(?<=\p{Script=Han})\s+(?=\p{Script=Han})/gu, '')
  // 2026-12-07 未识别治理：cleanName 不剥技术词/站点水印/HTML 实体，
  // 「钢琴家 HDR」「冲锋车 Two Thumbs Up 2015 -AilMWeb」整串送 TMDB 必空。
  // 先过 cleanSearchQuery 剥噪声（保留中英双语主体），再走既有 cleanName 清洗。
  const refine = (s: string) => restore(
    joinHan(cleanName(cleanSearchQuery(protect(s))))
      .replace(/(?:字幕)?文本$/u, '')
      .replace(/\s*v\d[\d\s.]*$/iu, '')
      .trim()
  )
  const cleaned = refine(raw)
  const fb = refine(fallback)
  const hanCount = (s: string) => s.match(/[\p{Script=Han}]/gu)?.length ?? 0
  const fallbackHasHan = hanCount(fb) >= 2
  // 有中文兜底时，纯拉丁清洗结果（zhua hdr 60 / zte五 只剩一个汉字）一律视为弱信号，
  // 避免把画质参数/拼音噪声当片名；无中文兜底时才接受拉丁片名。
  const hasSignal = (s: string) => hanCount(s) >= 2 || (!fallbackHasHan && /[A-Za-z]{4,}/u.test(s))
  if (hasSignal(cleaned)) return cleaned
  if (hasSignal(fb)) return fb
  // 纯符号标题清洗后为空：返回空串让调用方按未找到处理，绝不能把符号原文当搜索词
  return cleaned || fb
}

/** TMDB 未命中项：完整字段结构 + notFound 标记（与 tmdbMeta 的 notFound 语义一致） */
function notFoundWork(w: Record<string, any>): Record<string, any> {
  const mediaType = normalizeMediaType(w.kind)
  return {
    tmdbId: 0,
    source: 'tmdb',
    mediaType: META_MATCHABLE_KINDS.has(mediaType) ? mediaType : 'movie',
    title: w.title,
    originalTitle: null,
    releaseDate: null,
    year: null,
    posterPath: null,
    backdropPath: null,
    overview: '',
    voteAverage: null,
    genres: [],
    notFound: true,
    ...baseWorkItem(w)
  }
}

/**
 * 非影视项（book/comic/software/course/music/other）的规则判定结构（M2）：
 * 保留 kind/cleanTitle/sizeHint 供纯文本降级展示；tmdbId=0 由 FilmService 发站内伪 ID 建 film 行
 * （mediaType 透传真实 kind，唯一键不冲突）。extraMeta 预置 sizeHint，可选并入书籍富化字段。
 */
function ruleWorkItem(w: Record<string, any>, bookMeta?: Record<string, any> | null): Record<string, any> {
  const extraMeta: Record<string, unknown> = {}
  if (w.sizeHint) extraMeta.sizeHint = w.sizeHint
  if (bookMeta) {
    if (bookMeta.authors?.length) extraMeta.authors = bookMeta.authors
    if (bookMeta.publisher) extraMeta.publisher = bookMeta.publisher
    if (bookMeta.volumeId) extraMeta.volumeId = bookMeta.volumeId
    if (bookMeta.doubanSubjectId) extraMeta.doubanSubjectId = bookMeta.doubanSubjectId
  }
  // 书籍富化 meta 自带 source（googlebooks/douban，2026-10-09 豆瓣接入后不再硬编码）
  const bookSource: string = bookMeta?.source ?? 'rule'
  const item: Record<string, any> = {
    tmdbId: 0,
    source: bookSource,
    mediaType: normalizeMediaType(w.kind),
    title: bookMeta?.title || w.title,
    originalTitle: bookMeta?.subtitle ?? null,
    releaseDate: bookMeta?.publishedDate ?? null,
    year: bookMeta?.year ?? null,
    posterPath: bookMeta?.posterPath ?? null,
    backdropPath: null,
    overview: bookMeta?.overview ?? '',
    voteAverage: null,
    genres: bookMeta?.categories?.length ? bookMeta.categories : [],
    notFound: !bookMeta,
    ...baseWorkItem(w),
    contentTypeSource: bookSource,
    // M5-1：works 携带的 kind 判定置信度随边落库（低于门槛的项在 CodeReview 序列化层已被拆走，不会到这里）
    contentConfidence: typeof w.confidence === 'number' ? w.confidence : null
  }
  if (Object.keys(extraMeta).length) item.extraMeta = extraMeta
  return item
}

/** TMDB detail 附带取主演与关键词（movie: keywords.keywords / tv: keywords.results）；tmdbId 级缓存避免重复请求 */
const creditsCache = new Map<number, { actors: string[]; tags: string[] }>()
async function fetchCreditsAndTags(mediaType: string, tmdbId: number): Promise<{ actors: string[]; tags: string[] }> {
  if (!['movie', 'tv'].includes(mediaType) || !tmdbId) return { actors: [], tags: [] }
  if (creditsCache.has(tmdbId)) return creditsCache.get(tmdbId)!
  let out = { actors: [] as string[], tags: [] as string[] }
  try {
    const d: any = await tmdbMetaService.tmdbGet(`/3/${mediaType}/${tmdbId}`, {
      language: 'zh-CN',
      append_to_response: 'credits,keywords'
    })
    const actors: string[] = (d?.credits?.cast ?? []).slice(0, 4).map((c: any) => c?.name).filter(Boolean)
    const kw: any[] = d?.keywords?.keywords ?? d?.keywords?.results ?? []
    const tags: string[] = kw.slice(0, 6).map((k: any) => k?.name).filter(Boolean)
    out = { actors, tags }
  } catch {
    /* 保持空 */
  }
  creditsCache.set(tmdbId, out)
  // 无界 Map 防御：超过 2000 条清空（长跑批进程内存保护；命中价值随进程生命周期递减）
  if (creditsCache.size > 2000) creditsCache.clear()
  return out
}

/** 季级 TMDB 元数据：/3/tv/{tvId}/season/{n}，季有独立的海报/简介/集数/上映日期 */
async function fetchSeasonDetail(tvId: number, seasonNumber: number): Promise<any | null> {
  try {
    const d: any = await tmdbMetaService.tmdbGet(`/3/tv/${tvId}/season/${seasonNumber}`, { language: 'zh-CN' })
    if (!d || d.success === false) return null
    return d
  } catch {
    return null
  }
}

export async function enrichWorks(result: Record<string, any>, treeKind: TreeContentKind = 'unknown'): Promise<void> {
  if (!Array.isArray(result.works) || result.works.length === 0) return
  const enriched: Record<string, any>[] = []
  // 与 works 平级的聚合搜索关键词：全作品主演 + TMDB 关键词 + 作品名，去重
  const actorSet = new Set<string>()
  const tagSet = new Set<string>()
  for (const w of result.works) {
    try {
      // 内容形态硬约束（0926 误配治理）：树形态与单元 kind 冲突时以树为准改路由——
      // 游戏树的 movie/tv 单元（跨媒介 IP 同名误判，实测文明六→《四大文明》）一律改走
      // RAWG 游戏路由（相似度守卫+未命中落 notFound）；影视树的 game 单元改走 TMDB 路由
      w.kind = resolveWorkKindByTree(normalizeMediaType(w.kind), treeKind)
      // M3 kind 路由（AI 资源类型清洗，.docs/09-20 §3）：非影视项不走 TMDB；
      // book/comic 先试 Google Books 富化（被墙熔断时快速跳过，反代配置后自动恢复），
      // 其余 kind（software/course/music/other）直接落规则判定结构
      if (!META_MATCHABLE_KINDS.has(normalizeMediaType(w.kind))) {
        const kind = normalizeMediaType(w.kind)
        let bookMeta: Record<string, any> | null = null
        if (kind === 'book' || kind === 'comic') {
          // 豆瓣优先（2026-10-09：中文书覆盖天花板，suggest 无简介），未命中回落 Google Books
          //（有简介/出版社；被墙熔断时快速跳过）。两源 meta 都带 source 字段供 ruleWorkItem 归源
          bookMeta = ((await searchDoubanBookMeta(w.title)) ?? (await searchBookMeta(w.title))) as Record<string, any> | null
          await new Promise((r) => setTimeout(r, TMDB_ENRICH_GAP_MS))
        }
        enriched.push(ruleWorkItem(w, bookMeta))
        continue
      }
      // cleanTitle 只剥「｜尾巴」与分辨率噪声、不剥年份括号；AI title 带的「 (2017)」后缀
      // 会显著拉低 TMDB search 命中率（实测带年份 4/5 未命中，剥掉后命中），故先剥再查。
      // 尾部「(美版)」「(未删减)」等短注释括号同样干扰搜索（ER 实测遗留 bug），连同年份括号
      // 迭代剥净（「名 (2017)(美版)」两段都剥）；只剥尾部 ≤12 字注释，防误伤正常副标题
      let queryTitle = w.title
      for (;;) {
        const next = queryTitle
          .replace(/[（(]\s*(?:19|20)\d{2}\s*[)）]\s*$/, '')
          .replace(/[（(]\s*[^（）()]{1,12}\s*[)）]\s*$/, '')
          .trim()
        if (!next || next === queryTitle) break
        queryTitle = next
      }
      queryTitle = queryTitle.trim() || w.title
      // 分享标题兜底：works.title 可能是带符号的脏文件名，清洗后信号不足时用 share.title 搜外部源
      const fallbackTitle = String((result as any).fallbackTitle ?? '')
      // M5-3（提链准入）：game 不再混入 TMDB（游戏不在 TMDB 库，历史上必 miss → 伪 ID 占位），
      // 改走 RAWG 首选命中——正外部 ID 直写 tmdbId 成真实游戏行；未命中按未找到落库，
      // 由 FilmService 伪 ID 收窄规则决定不建边（影视/游戏域必须正 ID）
      if (normalizeMediaType(w.kind) === 'game') {
        let hit: { externalId: number; title: string; originalTitle: string | null; releaseDate: string | null; year: number | null; posterPath: string | null; overview: string; voteAverage: number | null; genres: string[] } | null = null
        const gameSearchTitle = normalizeWorkQueryTitle(queryTitle, fallbackTitle)
        try {
          // 0922 T5.2：RAWG 搜索持久缓存（同标题重复刮削直接读库）
          const dbKey = metaCacheKeys.query(gameSearchTitle)
          const dbHit = await metaCacheService.get('game', dbKey)
          const r: any = dbHit && Array.isArray((dbHit as any).results)
            ? (dbHit as any)
            : await gameProvider.search(gameSearchTitle, 'game' as any, 1)
          if (!dbHit) void metaCacheService.put('game', dbKey, 'game', { results: r?.results ?? [] } as any)
          const first = r.results?.[0] ?? null
          // 首选命中相似度守卫：RAWG 对泛化/引流标题可能错配（0920 dry-run 误配教训），dice 或包含关系过线才认
          if (first) {
            const a = cleanName(first.title)
            const b = cleanName(gameSearchTitle)
            if (a && b && (dice(a, b) >= 0.3 || a.includes(b) || b.includes(a))) hit = first
          }
        } catch {
          /* RAWG 失败（网络/熔断）按未命中处理 */
        }
        await new Promise((r2) => setTimeout(r2, TMDB_ENRICH_GAP_MS))
        if (hit) {
          enriched.push({
            tmdbId: hit.externalId,
            source: 'rawg',
            mediaType: 'game',
            title: hit.title,
            originalTitle: hit.originalTitle ?? null,
            releaseDate: hit.releaseDate ?? null,
            year: hit.year ?? null,
            posterPath: hit.posterPath ?? null,
            backdropPath: null,
            overview: hit.overview ?? '',
            voteAverage: hit.voteAverage ?? null,
            genres: hit.genres ?? [],
            notFound: false,
            retrievedAt: new Date().toISOString(),
            aiTitle: w.title,
            evidence: w.evidence ?? null,
            evidencePaths: workEvidencePaths(w),
            sizeHint: w.sizeHint ?? null,
            seasonNumber: w.seasonNumber ?? null,
            seasons: w.seasons ?? null,
            episodes: w.episodes ?? null,
            contentTypeSource: 'rawg',
            contentConfidence: 0.85
          })
        } else {
          enriched.push(notFoundWork(w))
        }
        continue
      }
      // 剧集季项的 title 带季尾缀（「哥谭 第四季」），整串去搜剧必失败（实测 tmdbId=0），
      // 剥掉季尾缀拿剧名搜到剧，再用 seasonNumber 走季接口
      if (w.seasonNumber) {
        queryTitle =
          queryTitle
            .replace(/[（(【\[]?\s*(?:第\s*[一二三四五六七八九十百0-9]+\s*季|season\s*\d+|s\d{1,2})\s*[)）\]】]?\s*$/i, '')
            .trim() || queryTitle
        // 再剥「：副标题」（如「鬼灭之刃：无限城篇 第一章」→「鬼灭之刃」）：副标题是季/篇章名，
        // 拿它搜剧会错配到同名剧场版（实测鬼灭 5 个季项全错绑到无限城篇剧场版）
        const colonIdx = queryTitle.search(/[：:]/)
        if (colonIdx > 1) queryTitle = queryTitle.slice(0, colonIdx).trim()
      }
      // 特殊符号治理：搜索词统一走净化（去零宽 + cleanName + 分享标题兜底），
      // queryTitle 仍保留原文形态供第N部/季/副标题等模式提取使用
      const searchTitle = normalizeWorkQueryTitle(queryTitle, fallbackTitle)
      const meta0: any = await tmdbMetaService.enrichByTitle(searchTitle)
      let meta = meta0
      // 系列名前缀重试（M5 回填实战）：合集资源的单元标题常是相对部名（「第6部：万罚朝中」，
      // 系列名只在根标题），直搜必 miss——主搜失败且标题不含系列名时按序号换算重搜：
      // ①「系列名+数字」（电锯惊魂6，TMDB 只认紧凑形态）②「系列名+副题」③「系列名+原查询」
      const franchiseTitle = String(result.franchiseTitle ?? '').trim()
      if ((!meta || meta.tmdbId === 0) && franchiseTitle) {
        const fq = cleanName(searchTitle)
        if (!fq.includes(cleanName(franchiseTitle))) {
          const candidates: string[] = []
          const pm = queryTitle.match(/第\s*([0-9一二三四五六七八九十百两]+)\s*[部季]/)
          const n = pm ? parseCnNumber(pm[1]) : null
          if (n != null && n > 0) candidates.push(`${franchiseTitle}${n}`)
          const subtitle = queryTitle.replace(/第\s*[0-9一二三四五六七八九十百两]+\s*[部季][：:]?\s*/, '').trim()
          if (subtitle && subtitle !== queryTitle) candidates.push(`${franchiseTitle} ${subtitle}`)
          candidates.push(`${franchiseTitle} ${queryTitle}`)
          for (const cand of candidates) {
            const metaF: any = await tmdbMetaService.enrichByTitle(normalizeWorkQueryTitle(cand, fallbackTitle))
            if (metaF && metaF.tmdbId > 0) {
              meta = metaF
              break
            }
            await new Promise((r2) => setTimeout(r2, TMDB_ENRICH_GAP_MS))
          }
        }
      }
      // 季项两级降级：篇章名干扰会搜不到剧（实测「鬼灭之刃 第二季 无限列车篇」0 命中）——
      // 先剥季词重搜，仍失败取首个空格前词（剧名主干）重搜
      if ((!meta || meta.tmdbId === 0) && w.seasonNumber) {
        const stripped = queryTitle
          .replace(/第\s*[一二三四五六七八九十百0-9]+\s*季/gi, ' ')
          .replace(/season\s*\d+/gi, ' ')
          .replace(/\s{2,}/g, ' ')
          .trim()
        if (stripped && stripped !== queryTitle) meta = await tmdbMetaService.enrichByTitle(normalizeWorkQueryTitle(stripped, fallbackTitle))
        if ((!meta || meta.tmdbId === 0) && queryTitle.includes(' ')) {
          const head = queryTitle.split(/\s+/)[0]
          if (head.length >= 2 && head !== queryTitle) meta = await tmdbMetaService.enrichByTitle(normalizeWorkQueryTitle(head, fallbackTitle))
        }
      }
      // 2026-12-12 多源兜底（根因修复）：TMDB 主搜 + 系列名/季项重试全未命中时，
      // 国产综艺/网剧（喜人奇妙夜3 等）改走 youku/bangumi/douban。命中 meta 自带 source，
      // 让其带正外部 ID 进入下方成功分支，不再落 notFound。非影视 kind 已在前面 return，不进此路。
      let hitSource: string = 'tmdb'
      if (!meta || meta.tmdbId === 0) {
        const hit = await enrichByTitleMultiSource(searchTitle, normalizeMediaType(w.kind) === 'tv' ? 'tv' : 'movie', { skipTmdb: true })
        if (hit) {
          meta = hit.meta as any
          hitSource = hit.source
        }
      }
      if (meta && meta.tmdbId > 0) {
        if (hitSource === 'tmdb') {
          const { actors, tags } = await fetchCreditsAndTags(meta.mediaType, meta.tmdbId)
          actors.forEach((a) => actorSet.add(a))
          tags.forEach((t) => tagSet.add(t))
        }
        tagSet.add(meta.title)
        // 非 TMDB 兜底源（youku/bangumi/douban）的 id 不是 TMDB id，绝不能拿去打季接口；
        // 且优酷命中本身即「第三季」整部，直接作品级落库（season 用命中语义，不套 w.seasonNumber）。
        if (hitSource === 'tmdb' && meta.mediaType === 'tv' && w.seasonNumber) {
          // 剧集季级富化：works 粒度=季，用季接口拿独立海报/简介/集数/上映日期
          const sd: any = await fetchSeasonDetail(meta.tmdbId, w.seasonNumber)
          const seasonName = sd?.name ? `${meta.title} ${sd.name}`.trim() : `${meta.title} 第${w.seasonNumber}季`
          enriched.push({
            ...meta,
            title: seasonName,
            posterPath: sd?.poster_path || meta.posterPath,
            overview: sd?.overview || meta.overview,
            voteAverage: sd?.vote_average ?? meta.voteAverage,
            releaseDate: sd?.air_date ?? meta.releaseDate,
            year: sd?.air_date ? Number(String(sd.air_date).slice(0, 4)) : meta.year,
            episodesCount: Array.isArray(sd?.episodes) ? sd.episodes.length : null,
            seasonNumber: w.seasonNumber,
            aiTitle: w.title,
            evidence: w.evidence ?? null,
            evidencePaths: workEvidencePaths(w),
            sizeHint: w.sizeHint ?? null,
            seasons: w.seasons ?? null,
            episodes: w.episodes ?? null
          })
        } else {
          // 电影/非剧集，或兜底源命中：作品级完整元数据 + 识别上下文
          // 兜底源把 season 归零（命中即整部，如 youku「喜人奇妙夜 第三季」），避免带脏季号建 e: 键
          enriched.push({
            ...meta,
            aiTitle: w.title,
            evidence: w.evidence ?? null,
            evidencePaths: workEvidencePaths(w),
            sizeHint: w.sizeHint ?? null,
            seasonNumber: hitSource === 'tmdb' ? (w.seasonNumber ?? null) : 0,
            seasons: hitSource === 'tmdb' ? (w.seasons ?? null) : null,
            episodes: w.episodes ?? null,
            ...(hitSource !== 'tmdb' ? { contentTypeSource: hitSource } : {})
          })
        }
      } else {
        enriched.push(notFoundWork(w))
      }
    } catch {
      enriched.push(notFoundWork(w))
    }
    await new Promise((r) => setTimeout(r, TMDB_ENRICH_GAP_MS))
  }
  // 去重：作品级按 tmdbId、季级按 tmdbId+seasonNumber；未命中项（tmdbId=0）不去重，保留给人工核
  const seenKeys = new Set<string>()
  result.works = enriched.filter((w) => {
    if (w.tmdbId > 0) {
      const key = `${w.tmdbId}#${w.seasonNumber ?? 0}`
      if (seenKeys.has(key)) return false
      seenKeys.add(key)
    }
    return true
  })
  result.worksCount = result.works.length
  // 与 works 平级的搜索关键词聚合字段（主演 / TMDB 关键词 + 作品名）
  result.keywords = { actors: [...actorSet].slice(0, 30), tags: [...tagSet].slice(0, 30) }
}
