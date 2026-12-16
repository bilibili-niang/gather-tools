/**
 * ShareService 职责C：聚合纯加工管道（2026-10-27 自 index.ts 平移拆分，纯移动不改逻辑）
 *
 * 原 11 个类私有方法转模块级导出函数：this.x() 内部互调改模块函数调用；
 * 用到 shareRepo 的（buildWorkVersions/buildItemCards）改为首参传入，由 facade（index.ts）传 this.shareRepo。
 * numOrNull / sumTotalSize 为跨文件共享小工具（C 管道 + index.ts 的 A/B 查询入口共用），定位于此导出，
 * 避免 index ↔ workCards 循环 import。
 */

import { shareItemService } from '@/service/Share/ItemService'
import { cleanDisplayTitle } from '@/service/Share/shared/displayTitle'
import { normalizeGenresForDisplay } from '@/service/Share/shared/genreDisplay'
import {
  readCreditsFromExtra,
  readLanguagesFromExtra,
  readRuntimeFromExtra
} from '@/service/Share/shared/metaExtra'
import type ShareRepository from '@/repository/ShareRepository'
import { BusinessError } from '@behind/utils'

/** JSON_OBJECT 投影数值安全转换（tmdbMetaCard 子字段为字符串，前端契约要 number）。
 * null/undefined/空串返回 null 而非 0——Number(null)=0 曾让无评分条目显示「0.0 分」（0925 实测） */
export function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** 0922 T2.1：组内各版本 fileTree.totalSize 之和（无树/无投影成员计 0；全组无树返回 null） */
export function sumTotalSize(members: Array<Record<string, any>>): number | null {
  let sum = 0
  let hit = false
  for (const m of members ?? []) {
    const n = Number((m as any)?.totalSizePath)
    if (Number.isFinite(n) && n > 0) {
      sum += n
      hit = true
    }
  }
  return hit ? sum : null
}

/** 组内代表行比较器（两种口径共用）：活链 > 高浏览 > 稳定 id */
export function workRepComparator(a: any, b: any) {
  const aValid = Number(a.linkStatus) === 1 ? 1 : 0
  const bValid = Number(b.linkStatus) === 1 ? 1 : 0
  if (aValid !== bValid) return bValid - aValid
  if (Number(a.viewCount) !== Number(b.viewCount)) return Number(b.viewCount) - Number(a.viewCount)
  return String(a.id) < String(b.id) ? -1 : 1
}

/** 资源行 + 影片关联行 → 聚合输入行（share 行携带 films 平行数组，兼容旧聚合逻辑的输入形态） */
export function buildWorkInputRows(
  shareRows: Array<Record<string, any>>,
  films: Array<{ shareId: string; tmdbId: number; seasonNumber: number; title: string; originalTitle: string | null; genres: string[] | null; originCountries: string[] | null; posterPath: string | null; year: number | null; voteAverage: number | null; mediaType?: string; source?: string | null; contentTypeSource?: string | null }>
): Array<Record<string, any>> {
  const filmsByShare = new Map<string, typeof films>()
  for (const f of films) {
    const arr = filmsByShare.get(f.shareId) ?? []
    arr.push(f)
    filmsByShare.set(f.shareId, arr)
  }
  const rows: Array<Record<string, any>> = []
  for (const s of shareRows) {
    const list = filmsByShare.get(String(s.id))
    if (!list || list.length === 0) {
      // 无映射影片的资源单行（films 空聚合兜底）
      rows.push({ ...s, filmTmdbId: null, filmSeason: null, filmTitle: null, filmOriginalTitle: null, filmGenres: null, filmCountries: null, filmPoster: null, filmYear: null, filmVote: null, filmMediaType: null, filmSource: null, filmContentTypeSource: null })
      continue
    }
    for (const f of list) {
      rows.push({
        ...s,
        filmTmdbId: f.tmdbId,
        filmSeason: f.seasonNumber,
        filmTitle: f.title,
        filmOriginalTitle: f.originalTitle,
        filmGenres: f.genres,
        filmCountries: f.originCountries ?? null,
        filmPoster: f.posterPath,
        filmYear: f.year,
        filmVote: f.voteAverage,
        filmMediaType: f.mediaType ?? null,
        filmSource: f.source ?? null,
        filmContentTypeSource: f.contentTypeSource ?? null
      })
    }
  }
  return rows
}

/**
 * 平行行 → 按资源聚合影片 → 按 tmdbId 分组（快路径与全量路径共用）。
 * 组元数据取「全组范围内的季 0 整剧行」——首个成员可能只含某季影片（如只有第 2 季），
 * 必须让位给后续成员带来的季 0 行，否则卡片标题/年份会被季行顶替（parity 实测踩坑）。
 */
export function aggregateWorkRows(rows: Array<Record<string, any>>): {
  list: Array<{ key: string; rep: any; group: { members: any[]; seasons: Set<number>; films: any[]; meta: any }; versionCount: number }>
} {
  interface WorkFilm { tmdbId: number; season: number; title: string; originalTitle: string | null; genres: string[]; countries: string[]; poster: string | null; year: number | null; vote: number | null; mediaType: string | null; source: string | null; contentTypeSource: string | null }
  interface ShareRow { id: string; title: string; platform: string; extractCode: string | null; linkStatus: number; linkCheckedAt: Date | null; viewCount: number; createdAt: Date; fileCountPath: number | null; totalSizePath: number | null; films: WorkFilm[] }
  const byShare = new Map<string, ShareRow>()
  for (const r of rows) {
    let s = byShare.get(r.id)
    if (!s) {
      s = { id: r.id, title: r.title, platform: r.platform, extractCode: r.extractCode, linkStatus: r.linkStatus, linkCheckedAt: r.linkCheckedAt, viewCount: r.viewCount, createdAt: r.createdAt, fileCountPath: r.fileCountPath, totalSizePath: r.totalSizePath, films: [] }
      byShare.set(r.id, s)
    }
    const tid = Math.floor(Number(r.filmTmdbId))
    // 2026-12-08 作品卡短剧衔接：默认仍只接受正 TMDB ID；额外放行「回填的 tv 规则短剧」
    // ——负数伪 ID 中仅 source=rule + contentTypeSource=code + mediaType=tv 的才进作品卡。
    // 历史 movie 课件/非影视伪 ID（M5-3 当年拦截的垃圾）与 source=tmdb 的历史 tv 伪 ID 继续被挡。
    const isRuleShortDrama = tid < 0 && String(r.filmMediaType ?? '') === 'tv'
      && String(r.filmSource ?? '') === 'rule' && String(r.filmContentTypeSource ?? '') === 'code'
    if (Number.isFinite(tid) && (tid > 0 || isRuleShortDrama)) {
      let genres: string[] = []
      if (Array.isArray(r.filmGenres)) genres = r.filmGenres.map(String)
      else if (typeof r.filmGenres === 'string') { try { genres = JSON.parse(r.filmGenres) ?? [] } catch { genres = [] } }
      let countries: string[] = []
      if (Array.isArray(r.filmCountries)) countries = r.filmCountries.map(String)
      else if (typeof r.filmCountries === 'string') { try { countries = JSON.parse(r.filmCountries) ?? [] } catch { countries = [] } }
      s.films.push({
        tmdbId: tid, season: Math.floor(Number(r.filmSeason)) || 0,
        title: r.filmTitle, originalTitle: r.filmOriginalTitle ?? null, genres, countries,
        poster: r.filmPoster, year: r.filmYear, vote: r.filmVote,
        mediaType: r.filmMediaType ? String(r.filmMediaType) : null,
        source: r.filmSource ? String(r.filmSource) : null,
        contentTypeSource: r.filmContentTypeSource ? String(r.filmContentTypeSource) : null
      })
    }
  }

  interface WorkGroup { members: ShareRow[]; seasons: Set<number>; films: WorkFilm[]; meta: { tmdbId: number; title: string; posterPath: string | null; year: number | null; voteAverage: number | null; season: number } | null }
  const groups = new Map<string, WorkGroup>()
  const put = (key: string, share: ShareRow, films: WorkFilm[]) => {
    const g = groups.get(key) ?? { members: [], seasons: new Set<number>(), films: [], meta: null }
    g.members.push(share)
    g.films.push(...films)
    for (const f of films) if (f.season >= 1) g.seasons.add(f.season)
    if (films.length > 0) {
      const whole = films.find((f) => f.season === 0) ?? films[0]
      if (!g.meta || (g.meta.season !== 0 && whole.season === 0)) {
        g.meta = { tmdbId: whole.tmdbId, title: whole.title, posterPath: whole.poster || null, year: whole.year || null, voteAverage: whole.vote, season: whole.season }
      }
    }
    groups.set(key, g)
  }
  for (const s of byShare.values()) {
    const keys = new Map<string, WorkFilm[]>()
    for (const f of s.films) {
      const arr = keys.get(String(f.tmdbId)) ?? []
      arr.push(f)
      keys.set(String(f.tmdbId), arr)
    }
    if (keys.size > 0) {
      for (const [key, films] of keys) put(key, s, films)
    } else {
      put(`id-${s.id}`, s, [])
    }
  }

  const list = [...groups.entries()].map(([key, g]) => ({
    key,
    rep: [...g.members].sort(workRepComparator)[0],
    group: g as any,
    versionCount: g.members.length
  }))
  return { list }
}

/** 组级筛选判定（作品任一影片命中类型/年代/关键词；成员标题也参与关键词命中） */
export function workGroupHit(
  g: { members: any[]; films: any[] },
  genre: string | undefined,
  country: string | undefined,
  yearFrom: number,
  yearTo: number,
  kw: string | undefined
): boolean {
  const hasYear = (Number.isFinite(yearFrom) && yearFrom > 1900) || (Number.isFinite(yearTo) && yearTo > 1900)
  if (!genre && !country && !hasYear && !kw) return true
  const genreHit = !genre || g.films.some((f) => f.genres.includes(genre!))
  const countryHit = !country || g.films.some((f) => Array.isArray(f.countries) && f.countries.includes(country!))
  const yearHit = !hasYear || g.films.some((f) => Number.isFinite(f.year) && Number(f.year) > 1900
    && (!Number.isFinite(yearFrom) || !yearFrom || yearFrom <= 1900 || Number(f.year) >= yearFrom)
    && (!Number.isFinite(yearTo) || !yearTo || yearTo <= 1900 || Number(f.year) <= yearTo))
  const kwHit = !kw || g.films.some((f) => (f.title || '').toLowerCase().includes(kw!) || (f.originalTitle || '').toLowerCase().includes(kw!))
    || g.members.some((m) => (m.title || '').toLowerCase().includes(kw!))
  return genreHit && countryHit && yearHit && kwHit
}

/** R3 作品卡片字段裁剪（workMeta=组命中的作品元数据；coveredSeasons=全组对该作品的季覆盖） */
export function pluckWorkCard(r: any, versionCount = 1, opts: { workMeta?: any | null; coveredSeasons?: number[]; totalSize?: number | null } = {}) {
  const meta = opts.workMeta ?? r.tmdbMetaCard ?? null
  return {
    id: r.id,
    title: meta?.title || r.title,
    platform: r.platform,
    hasExtractCode: !!r.extractCode,
    linkStatus: Number(r.linkStatus),
    viewCount: Number(r.viewCount || 0),
    createdAt: r.createdAt,
    tmdbId: meta?.tmdbId ?? null,
    year: meta?.year ?? null,
    posterPath: meta?.posterPath ?? null,
    // TMDB 评分存于 voteAverage（历史代码误读 rating 恒 null，2026-09-15 修正）
    rating: numOrNull(meta?.voteAverage),
    fileCount: r.fileCountPath ?? null,
    /** 0922 T2.1：全组版本体积之和（fileTree.totalSize 投影求和；无树资源为 null） */
    totalSize: opts.totalSize ?? null,
    versionCount: Number(versionCount || 1),
    /** 全组资源对该作品的季覆盖（多季合集：如 [1,2,3,4,5]；空=整部/非剧集） */
    coveredSeasons: [...(opts.coveredSeasons ?? [])].sort((a, b) => a - b)
  }
}

/** 组内代表资源比较器（与 workRepComparator 同口径）：活链 > 高浏览 > 稳定 id */
export function itemRepComparator(a: any, b: any) {
  const aValid = Number(a.linkStatus) === 1 ? 1 : 0
  const bValid = Number(b.linkStatus) === 1 ? 1 : 0
  if (aValid !== bValid) return bValid - aValid
  if (Number(a.viewCount) !== Number(b.viewCount)) return Number(b.viewCount) - Number(a.viewCount)
  return String(a.id) < String(b.id) ? -1 : 1
}

/**
 * 热度求和（条目表无 viewCount 列）：候选条目 ids → 边表批查（含隐藏边，status=1 自行过滤）
 * → 公开口径 share 行批查（id+viewCount 投影）→ itemId → sum(viewCount)。
 * 非公开成员边不计热度——与卡片 viewCount=公开成员之和保持同口径。
 */
/**
 * 影片卡代表条目（卡面质量优先）：有海报/评分的季条目优先，其次任意一条。
 * 0924 首页聚合粒度=影片（同部影片多季条目合一卡），条目实体本身仍按季粒度保留。
 */
export function pickWorkMeta(items: any[]): any {
  const scored = items.map((it) => {
    let score = 0
    if (it.posterPath) score += 4
    if (it.externalId) score += 2
    if (it.matchStatus === 'matched' || it.matchStatus === 'verified') score += 1
    if (it.overview) score += 1
    return { it, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0]?.it ?? null
}

/**
 * 作品详情页副信息（2026-12-10）：分类/地区/上映/合集/演职员/片长/语言。
 *
 * 数据来源两个口径并存：
 * - 条目口径（itemVersionsByScope）：memberItems 是 share_item 行（genres 填充率 82%），
 *   演职员/片长/语言在 extraMeta 扩展位；
 * - 影片行口径（workVersionsViaMap）：head 是 share_film 行（genres 填充率 45%，extraMeta 同扩展位）。
 * 因此按「代表条目 → 其余作品项」顺序取第一个非空值，避免某一季条目缺字段导致整页空白。
 */
export function pickWorkSideMeta(items: any[], rep: any, kind: string | null | undefined): {
  genres: string[]
  genreTags: string[]
  originCountries: string[]
  releaseDate: string | null
  collectionName: string | null
  credits: ReturnType<typeof readCreditsFromExtra>
  runtime: number | null
  spokenLanguages: string[] | null
} {
  const rows = [rep, ...items].filter(Boolean) as any[]
  const firstArray = (key: 'genres' | 'originCountries'): string[] => {
    for (const it of rows) {
      const v = it?.[key]
      if (Array.isArray(v) && v.length) return v as string[]
    }
    return []
  }
  const extras = rows
    .map((it) => (it?.extraMeta && typeof it.extraMeta === 'object' ? (it.extraMeta as Record<string, unknown>) : null))
    .filter(Boolean) as Record<string, unknown>[]
  const credits = extras.map((e) => readCreditsFromExtra(e)).find(Boolean) ?? null
  const runtime = extras.map((e) => readRuntimeFromExtra(e)).find((v) => v != null) ?? null
  const spokenLanguages = extras.map((e) => readLanguagesFromExtra(e)).find(Boolean) ?? null
  const collectionName =
    extras.map((e) => (typeof e.collectionName === 'string' ? e.collectionName : null)).find(Boolean) ?? null
  const releaseDate = rows.map((it) => (it?.releaseDate ? String(it.releaseDate) : null)).find(Boolean) ?? null

  const { genres, genreTags } = normalizeGenresForDisplay(firstArray('genres'), kind)
  return {
    genres,
    genreTags,
    originCountries: firstArray('originCountries'),
    releaseDate,
    collectionName,
    credits,
    runtime,
    spokenLanguages
  }
}

/**
 * 影片详情页成员资源排序键：「内容文件大小之和」（0924 用户需求）。
 * 三级兜底：①磁力/电驴链接自带文件大小（ed2k 第 4 段 / magnet xl= 参数）；
 * ②网盘资源按该影片 evidence 路径在文件树内汇总的体积（资源总大小≠影片体积，合集资源会虚高）；
 * ③兜底资源总大小 totalSizePath；全无则 0（排序垫底）。
 */
export function computeContentSize(plain: Record<string, any>, evidencePaths: string[]): number {
  const url = String(plain.url || '')
  if (url.startsWith('ed2k://')) {
    const parts = url.split('|')
    const size = Number(parts[3])
    if (Number.isFinite(size) && size > 0) return size
  } else if (url.startsWith('magnet:')) {
    const m = url.match(/[?&]xl=(\d+)/)
    if (m) return Number(m[1])
  }
  // 网盘资源：evidence 路径在文件树内的体积和（路径不区分大小写匹配；命中目录取子树聚合）
  const fileTree = plain.fileTree && typeof plain.fileTree === 'object' ? (plain.fileTree as any) : null
  if (fileTree?.tree && evidencePaths.length) {
    const wanted = new Set(evidencePaths.map((p) => String(p).toLowerCase()))
    const aggregate = (node: any): number => {
      let sum = 0
      for (const child of node.children ?? []) {
        sum += child.type === 'dir' ? aggregate(child) : Number(child.size) || 0
      }
      return sum
    }
    let hit = 0
    const walk = (node: any, prefix: string): void => {
      for (const child of node.children ?? []) {
        const path = prefix ? `${prefix}/${child.name}` : String(child.name)
        if (wanted.has(path.toLowerCase())) {
          hit += child.type === 'dir' ? aggregate(child) : Number(child.size) || 0
          continue
        }
        if (child.type === 'dir') walk(child, path)
      }
    }
    walk(fileTree.tree, '')
    if (hit > 0) return hit
  }
  return Number(plain.totalSizePath) || 0
}

/**
 * 影片详情页成员资源行 → 版本卡（0924 用户需求：不再下钻，卡即终点）：
 * 按「内容文件大小之和」降序；coveredSeasons=该资源覆盖的季集合（tv）；payload 带
 * url/extractCode 供前端直接外跳网盘链接。全组无公开成员 → 404。
 * forAdmin=true（0925 管理员口径版本网格）：放宽公开口径（下架/无树资源可见），
 * 版本行带 status，排序在线优先（C 端全为在线行，行为不变）。
 */
export async function buildWorkVersions(shareRepo: ShareRepository, memberItems: any[], repItem: any, forAdmin = false) {
  const edges = (await shareItemService.listEdgesByItemIds(memberItems.map((it) => String(it.id)))).filter(
    (e: any) => Number(e.status) === 0
  )
  const shareIds = [...new Set(edges.map((e: any) => String(e.shareId)))]
  const rows = shareIds.length
    ? await shareRepo.findWorkMemberRows(shareIds, forAdmin ? { publicScope: false } : undefined)
    : []
  if (!rows.length) throw new BusinessError('作品不存在或暂无资源', 404)
  const rowById = new Map<string, Record<string, any>>(rows.map((r) => [String(r.id), r]))
  // 每个成员资源：覆盖季集合 + 影片证据路径（evidence 路径跨该资源的全部成员条目边合并）
  const seasonsByShare = new Map<string, Set<number>>()
  const evidenceByShare = new Map<string, string[]>()
  for (const e of edges) {
    const shareId = String(e.shareId)
    if (!rowById.has(shareId)) continue
    const item = memberItems.find((it) => String(it.id) === String(e.itemId))
    if (item && item.kind === 'tv' && Number(item.seasonNumber) > 0) {
      const set = seasonsByShare.get(shareId) ?? new Set<number>()
      set.add(Number(item.seasonNumber))
      seasonsByShare.set(shareId, set)
    }
    const paths: string[] = e.evidence?.paths ?? []
    if (paths.length) {
      const merged = evidenceByShare.get(shareId) ?? []
      evidenceByShare.set(shareId, [...merged, ...paths])
    }
  }
  const versions = rows
    .map((plain) => {
      const shareId = String(plain.id)
      const contentSize = computeContentSize(plain, evidenceByShare.get(shareId) ?? [])
      return {
        id: shareId,
        // 版本卡标题与头部影片名一致（0925 用户反馈）：资源自有标题在下方「资源详情」面板展示
        title: repItem?.title ?? plain.title,
        platform: plain.platform,
        // 版本卡复用 ResourceCard：同影片同图（代表条目海报）
        posterPath: repItem?.posterPath ?? null,
        hasExtractCode: !!plain.extractCode,
        linkStatus: Number(plain.linkStatus),
        linkCheckedAt: plain.linkCheckedAt,
        viewCount: Number(plain.viewCount || 0),
        fileCount: plain.fileCountPath ?? null,
        // totalSize 语义 = 该影片在此资源内的内容体积（排序与展示同口径）
        totalSize: contentSize > 0 ? contentSize : null,
        createdAt: plain.createdAt,
        /** TG 来源徽章（ResourceCard 消费） */
        source: plain.source ?? null,
        // 资源状态（C 端恒 0；管理端口径含下架行，前端据此刻「已下架」徽章）
        status: Number(plain.status ?? 0),
        coveredSeasons: [...(seasonsByShare.get(shareId) ?? [])].sort((a, b) => a - b),
        url: String(plain.url || ''),
        extractCode: plain.extractCode || null
      }
    })
    .sort(
      (a, b) =>
        Number(a.status) - Number(b.status) ||
        (b.totalSize ?? 0) - (a.totalSize ?? 0) ||
        itemRepComparator(a, b)
    )
  return versions
}

/**
 * 影片卡拼装（0924 首页聚合粒度=影片）：同部影片全部季条目合一卡——
 * 卡面取代表条目（pickWorkMeta），versionCount/viewCount/totalSize 取全部季成员资源并集之和，
 * 季条目证据细节保留在条目详情（卡片 groupKey=影片键，点进即影片详情页）。
 */
export async function buildWorkCards(works: Array<{ workId: string; workKey: string; workTitle?: string | null; items: any[]; rep: any; members: Array<Record<string, any>> }>): Promise<Array<Record<string, any>>> {
  if (!works.length) return []
  // 2026-12-09 首页 displayTitle 补齐：首页卡按 item.title 展示（已 normTitle 清洗的作品名）。
  // 不再采信 share 的 tmdbMeta 作正式名——资源级主绑定在合集/错绑场景与 item 作品不一致
  // （实测游戏条目挂电视剧 meta、剧名挂日期占位 meta），会产出错误展示名。
  // 用 cleanDisplayTitle 保守清洗 item.title：脏短剧标题洗净，正常影视零变化，顺带洗净存量脏卡。
  const cards: Array<Record<string, any>> = []
  for (const w of works) {
    const members = w.members
    if (!members.length) continue
    const rep = [...members].sort((a, b) => itemRepComparator(a, b))[0]
    const latestCreatedAt = w.items.reduce(
      (acc, it) => (new Date(it.createdAt).getTime() > new Date(acc).getTime() ? it.createdAt : acc),
      w.items[0]?.createdAt ?? w.rep.createdAt
    )
    // 展示名：作品表标题（后台编辑优先）→ 代表条目标题回退；保守清洗，不采信资源级 tmdbMeta
    // （2026-12-10 作品管理页：share_work.title 此前只写不读，后台编辑需反映到 C 端卡片）
    const displayTitle = cleanDisplayTitle(w.workTitle || w.rep.title)
    cards.push({
      id: w.rep.id,
      /** 作品不可变身份（2026-12-10）：前端跳详情页用此，替代派生的 groupKey */
      workId: w.workId,
      displayTitle,
      /** 代表资源 share.id：重匹配弹窗在未跑 AI 识别时用它兜底，勿与代表条目 id 混淆 */
      shareId: String(rep.id),
      groupKey: w.workKey,
      title: w.rep.title,
      kind: w.rep.kind,
      // 影片卡不带季角标（多季合一），前端按 0 走年份展示
      seasonNumber: 0,
      externalSource: w.rep.externalSource && w.rep.externalSource !== 'none' ? w.rep.externalSource : null,
      externalId: w.rep.externalId || null,
      platform: rep.platform,
      // 成员平台去重（2026-10-24 作品卡 hover 平台 icon 组数据源）
      platforms: [...new Set(members.map((m) => String(m.platform)).filter(Boolean))],
      hasExtractCode: !!rep.extractCode,
      linkStatus: Number(rep.linkStatus),
      viewCount: members.reduce((sum, m) => sum + (Number(m.viewCount) || 0), 0),
      createdAt: latestCreatedAt,
      year: w.rep.year ?? null,
      posterPath: w.rep.posterPath ?? null,
      rating: numOrNull(w.rep.voteAverage),
      fileCount: (rep.fileCountPath as number | null) ?? null,
      totalSize: sumTotalSize(members),
      versionCount: members.length
    })
  }
  return cards
}

/**
 * 当页条目 → 卡片（当页约 20 条，批查边与资源行不 N+1）：
 * 边过滤 status=0 后 ∩ 公开口径资源行（findWorkShareRows，活链投影含 fileCountPath/totalSizePath），
 * 成员资源按 itemRepComparator 排序取代表 rep；viewCount/totalSize 取成员之和，versionCount=成员数。
 * 条目可能只剩非公开成员边（资源后下架/软删）：无成员不成卡（total 对此类条目短暂虚高，可接受）
 */
export async function buildItemCards(shareRepo: ShareRepository, items: any[]): Promise<Array<Record<string, any>>> {
  if (!items.length) return []
  const edges = (await shareItemService.listEdgesByItemIds(items.map((it) => String(it.id)))).filter(
    (e: any) => Number(e.status) === 0
  )
  const shareIds = [...new Set(edges.map((e: any) => String(e.shareId)))]
  const shareRows = shareIds.length ? await shareRepo.findWorkShareRows({ ids: shareIds }) : []
  const shareById = new Map<string, Record<string, any>>(shareRows.map((r) => [String(r.id), r]))
  const membersByItem = new Map<string, Array<Record<string, any>>>()
  for (const e of edges) {
    const share = shareById.get(String(e.shareId))
    if (!share) continue
    const arr = membersByItem.get(String(e.itemId)) ?? []
    arr.push(share)
    membersByItem.set(String(e.itemId), arr)
  }
  const cards: Array<Record<string, any>> = []
  for (const item of items) {
    const members = membersByItem.get(String(item.id))
    if (!members?.length) continue
    const rep = [...members].sort((a, b) => itemRepComparator(a, b))[0]
    const viewCount = members.reduce((sum, m) => sum + (Number(m.viewCount) || 0), 0)
    cards.push({
      id: item.id,
      /** 代表资源 share.id：条目卡与作品卡同口径，供重匹配兜底 */
      shareId: String(rep.id),
      groupKey: item.groupKey,
      title: item.title,
      kind: item.kind,
      seasonNumber: Number(item.seasonNumber) > 0 ? Number(item.seasonNumber) : 0,
      externalSource: item.externalSource && item.externalSource !== 'none' ? item.externalSource : null,
      externalId: item.externalId || null,
      platform: rep.platform,
      hasExtractCode: !!rep.extractCode,
      linkStatus: Number(rep.linkStatus),
      viewCount,
      // 卡时间=条目收录时间（卡=条目后与旧「代表资源时间」语义不同）
      createdAt: item.createdAt,
      year: item.year ?? null,
      posterPath: item.posterPath ?? null,
      rating: numOrNull(item.voteAverage),
      fileCount: (rep.fileCountPath as number | null) ?? null,
      // 0922 T2.1 口径延续：全组版本体积之和（无树成员计 0；全组无树为 null）
      totalSize: sumTotalSize(members),
      versionCount: members.length
    })
  }
  return cards
}
