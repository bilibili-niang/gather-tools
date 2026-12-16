/**
 * Share Service - 分享核心
 *
 * Story: 1-4-service-layer (Task 3)
 * 资源管理收敛为纯爬取管线（2026-08-27）：用户自主发布线下线，
 * 保留 列表 / 详情 / 后台状态管理；资源由 PanCrawl 爬取写入，链接健康由 ShareLinkCheckService 维护
 *
 * 2026-10-27 facade 拆分（本文件 = 类壳 + 职责A C端查询/SWR缓存 + 职责B 查询入口）：
 * - 职责C 聚合纯加工管道 → ./workCards（模块函数，shareRepo 需要处参数传入）
 * - 职责D 全量聚合+快照引擎 → ./worksAggregate（worksSnapshotRepo/SavedAt 降为模块级变量）
 * - 职责E 管理端写路径 + detail/reportView/publicViewByHash → ./adminMutate（shareRepo 首参传入，本 facade 委托）
 * 公开方法名/签名/返回值逐一不变，消费方（ShareController/ShareItemController/main.ts 单例）零改动；
 * 既有 query.ts / batchRemove.ts 不动。
 */

import { Sequelize, Op } from 'sequelize'
import ShareRepository from '@/repository/ShareRepository'
import Share from '@/schema/share/Share'
import { shareItemService, isPrimaryItemRow } from '@/service/Share/ItemService'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareWork from '@/schema/share/ShareWork'
import { getShareSearchGates } from '@/service/Share/shared/searchGates'
import { displayTitleOf } from '@/service/Share/shared/displayTitle'
import { normalizeItemTitle } from '@/service/Share/shared/itemGroupKey'
import { registerWorksRebuild, getVersionsCache, setVersionsCache } from '@/service/Share/shared/worksCache'
import { type ShareListParams } from '@/service/Share/ShareService/query'
import { SHARE_STATUS, TMDB_GENRE_WHITELIST } from '@/config/shareEnums'
import { buildShareListWhere } from './query'
import { shareTagService } from '@/service/Share/ShareTagService'
import { BusinessError } from '@behind/utils'
import { info as logInfo, warn as logWarn } from '@/config/log4j'
import { aggregateWorkRows, buildWorkCards, buildWorkInputRows, buildWorkVersions, numOrNull, pickWorkMeta, pickWorkSideMeta, pluckWorkCard, sumTotalSize, workGroupHit } from './workCards'
import { getWorksAggregate } from './worksAggregate'
import { createLandingCache, parseLandingSnapshot, type LandingPayload } from '../shared/landingCache'
import { adminBatchHardDelete, adminBatchRemove, adminBatchRestore, adminBatchSetStatus, adminHardDelete, adminRemove, adminRestore, adminSetStatus, detail, publicViewByHash, reportView } from './adminMutate'

/** 随机推荐批次缓存 TTL（sort=random，2026-10-11；热门区降为批次级随机） */
const RANDOM_CACHE_TTL_MS = 60 * 1000

/** genres JSON 字段防御性归一（mysql2 对 JSON 列一般回数组，兼容历史字符串形态） */
function toGenreArray(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v === 'string') {
    try {
      const parsed = JSON.parse(v)
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }
  return []
}

/**
 * FR-1 首页文件树门槛过滤（仅 C 端公开列表）：
 * JSON 路径 `'fileTree.tree' != null` 生成 `json_unquote(json_extract(...)) != 'null'`，
 * 双判 SQL NULL 与 JSON null（探测过但 tree=null 的资源如百度 -21 处罚态也算无树）。
 * JSON_EXTRACT 无索引全表扫——当前量级（数百行）可接受，过万需生成列+索引（需求 §3.5）
 */

export default class ShareService {
  private shareRepo: ShareRepository
  /** landingSummary 快照缺失兜底缓存（2026-12-03）：快照由 dataClean 刷新，但生产走工作流版
   *  漏了刷新节点，快照恒缺失会让每次 platforms 现场全表扫描 8s。快照读不到时用本 SWR 兜底，
   *  TTL 内直返/过期后台重算先返旧值/冷启动并发去重——语义与 worksCache 同款，独立状态。 */
  private landingCache = createLandingCache()
  /** 首页影片聚合缓存（2026-10-04 列表接口极致优化）：works[] 全量组装（条目全扫+去季分组+
   *  代表挑选+热度汇总+成员资源行并轨）实测服务端 5.4s——15k 条目跨网拉回 + 15k-id IN 边批查 +
   *  8k-id IN 资源批查三趟跨网往返；而筛选（kw/genre/年份/平台/标签）与排序全部可对内存 works[] 进行。
   *  landing 同款 SWR：TTL 内纯内存零 DB（毫秒级），过期后台重算先返旧值；数据变更最迟 5 分钟可见
   *  （首页聚合允许分钟级延迟，与 landingSummary 同一先例）。
   *  2026-10-11 状态下沉 shared/worksCache：写路径失效（invalidateWorksCache）要被
   *  ShareItemService 触达，直接互引会 service↔service 循环依赖 */
  /** 随机推荐批次缓存（sort=random，TTL 内同批返回；见 list 方法注释） */
  private randomCache: { data: Awaited<ReturnType<ShareService['computeList']>>; at: number } | null = null

  constructor() {
    this.shareRepo = new ShareRepository()
    // 写路径失效入口（shared/worksCache.invalidateWorksCache）触发到这里：置过期标记后走同一
    // getWorksAggregate——过期分支开后台重算先返旧值，冷启动分支共享 building，读路径零改动
    registerWorksRebuild(() => {
      void getWorksAggregate(this.shareRepo)
    })
  }

  /**
   * 列表（分页 + 筛选 + 排序；公开调用方由 Controller 固定来源和状态）
   *
   * sort 白名单映射（FR-4）：拒绝任意列名防注入；所有排序追加 id 次级键，
   * 保证同值行分页稳定（爬取资源 createdAt 同秒入库大量存在）
   * publicScope（FR-1）：仅 C 端公开列表传 true——附加「有文件树」硬过滤，
   * 管理端不传看全量（无树资源留给管理员补探测/找回码）
   */
  async list(query: ShareListParams) {
    // sort=random（landing 热门资源区唯一调用方）：ORDER BY RAND() 全候选 filesort
    // （公开口径 2.7w 候选内网实测 4s+，量级注释停留在 3k 时代）——随机区降为批次级随机
    // （60s 换一批，landingSummary 同款缓存先例），TTL 内命中毫秒级
    if (query.sort === 'random') {
      const cached = this.randomCache
      if (cached && Date.now() - cached.at < RANDOM_CACHE_TTL_MS) return cached.data
      const data = await this.computeList(query)
      this.randomCache = { data, at: Date.now() }
      return data
    }
    return this.computeList(query)
  }

  private async computeList(query: ShareListParams) {
    // 分页归一（单一兜底）：入口层虽已 normalizePositiveInt，类型上 current/size 仍可省略，
    // 在此归一一次供全方法使用，消除各调用点的重复 `|| 1 / || 20` 兜底
    const current = query.current || 1
    const size = query.size || 20
    const where: any = buildShareListWhere(query)
    if (query.tagIds?.length) {
      const taggedIds = await shareTagService.findShareIdsByAllTags(query.tagIds)
      if (!taggedIds?.length) {
        return { records: [], total: 0, current, size, pages: 0 }
      }
      where.id = { [Op.in]: taggedIds }
    }
    if (query.publicScope) {
      // HAS_TREE 门槛（2026-10-04 生成列化）：hasTree 真列替代 fileTree JSON 双判。
      // 2026-11-19 闸门配置：requireHasTree=false（设置页放开）时不加本条件，
      // 同时 status/sourceType 闸门也按配置放行——与 buildPublicScopeWhere 口径对齐
      const gates = await getShareSearchGates()
      if (gates.requireHasTree) {
        where[Op.and] = [...((where[Op.and] as unknown[]) ?? []), Sequelize.literal('`share`.`hasTree` = 1')]
      }
      // 上架门槛：C 端 Controller 固定传 status=ONLINE；配置放开时需从 where 移除，
      // 否则双闸叠加配置失效（Controller 层无法感知配置，故在此统一收敛）
      if (!gates.requireOnline && query.status === SHARE_STATUS.ONLINE) {
        delete where.status
      }
      // 来源口径：配置显式给定时覆盖 buildShareListWhere 的默认（crawl+import）；
      // 仅在 C 端（query.sourceType 未显式传）时收敛，管理端筛选行为不变
      if (!query.sourceType && gates.sourceTypes.length) {
        where.sourceType = { [Op.in]: [...gates.sourceTypes] }
      }
      // 覆盖索引（sourceType,status,hasTree,...）在闸门放开后仍可作覆盖扫描，hint 不变
    }
    const SORT_WHITELIST: Record<string, any> = {
      createdAt: 'createdAt',
      created_at: 'createdAt',
      viewCount: 'viewCount',
      view_count: 'viewCount',
      updatedAt: 'updatedAt',
      updated_at: 'updatedAt',
      // R5 评分排序：tmdbMeta JSON 列（未富化行 rating 为 NULL 排在后）；
      // JSON 函数取值走 ORM fn 表达式（fn 组合是官方抽象层，非裸 SQL 字符串）
      rating: Sequelize.fn('JSON_EXTRACT', Sequelize.col('tmdbMeta'), Sequelize.literal("'$.rating'"))
    }
    const sortField = query.sort ? SORT_WHITELIST[query.sort] : undefined
    // 管理端表头方向排序：descs/ascs 命中白名单才生效（未命中键静默回退默认排序，
    // 防任意列名注入），显式传了表头排序时优先于 C 端 sort 单参
    const headerSortField = query.descs
      ? SORT_WHITELIST[query.descs]
      : query.ascs
        ? SORT_WHITELIST[query.ascs]
        : undefined
    const headerSortDir = query.descs ? 'DESC' : 'ASC'
    // 0922 落地页随机推荐：sort=random 走 ORDER BY RAND()（当前量级 3k 行全表排序无压力；
    // fn 是官方抽象层非裸 SQL。随机排序无方向语义，单元素数组不加 DESC/ASC）
    const order: any[] =
      query.sort === 'random'
        ? [[Sequelize.fn('RAND')]]
        : headerSortField
          ? [[headerSortField, headerSortDir], ['id', 'ASC']]
          : [[sortField || 'createdAt', 'DESC'], ['id', 'ASC']]

    const page = await this.shareRepo.listParallel(
      { current, size },
      {
        where,
        order,
        // C 端公开口径（status+hasTree 等值 + sourceType IN）强制覆盖索引：优化器自选
        // idx_share_status_createdAt 会 9.4k 行逐行回表（撞大 JSON 行页）实测内网 4.8s，
        // 覆盖索引 (sourceType,status,hasTree,createdAt,id,deletedAt) 实测内网 ~0.5s（2026-10-11）；
        // deletedAt 入索引后 id 阶段全覆盖零回表，EXPLAIN ANALYZE 0.58ms（当晚实测）
        forceIndex: query.publicScope ? 'idx_share_sourceType_status_hasTree_createdAt_id' : undefined,
        // 0929 优化（实测 fileTree 长尾 468KB 致 SELECT * 分页 582ms → 瘦列 63ms）：列表剔除 fileTree 全文，
        // 以 hasTree 布尔投影替代（前端提取码派生态只需 tree 存在性）；软删行可见开关同前
        // 2026-10-04 极致优化：COUNT 与 SELECT 并行（findAndCountAll 内部串行，墙钟=和 → 并行=最大值）；
        // tmdbMeta 经 JSON_REMOVE 剔除 overview/backdropPath——列表/卡片不消费这两个大字段；
        // aiReviewResult 只投影列表消费的 kind + rejectedWorksCount（原审计 JSON 占列表载荷 51%，
        // size=1000 时 ~390KB；完整审计走条目详情，列表 hover 只需类型与未采纳数）
        attributes: {
          exclude: ['fileTree', 'tmdbMeta', 'aiReviewResult'],
          include: [
            // 2026-10-04 生成列化：hasTree 真列（原 JSON 双判 literal）
            [Sequelize.literal('`share`.`hasTree` = 1'), 'hasTree'],
            [Sequelize.fn('JSON_REMOVE', Sequelize.col('tmdbMeta'), Sequelize.literal("'$.overview'"), Sequelize.literal("'$.backdropPath'")), 'tmdbMeta'],
            [Sequelize.fn('JSON_OBJECT',
              Sequelize.literal("'kind'"), Sequelize.fn('JSON_UNQUOTE', Sequelize.fn('JSON_EXTRACT', Sequelize.col('aiReviewResult'), Sequelize.literal("'$.kind'"))),
              Sequelize.literal("'rejectedWorksCount'"), Sequelize.fn('JSON_LENGTH', Sequelize.fn('JSON_EXTRACT', Sequelize.col('aiReviewResult'), Sequelize.literal("'$.rejectedWorks'"))),
              // 2026-12-04 displayTitle：mismatch（短剧错绑 tmdbMeta）时禁止采信 tmdb 正式名，
              // 需在列表投影带 match 供纯函数判定，避免把错绑的"泰坦尼克号"端上桌
              Sequelize.literal("'match'"), Sequelize.fn('JSON_UNQUOTE', Sequelize.fn('JSON_EXTRACT', Sequelize.col('aiReviewResult'), Sequelize.literal("'$.match'")))
            ), 'aiReviewResult']
          ]
        },
        ...((query.withDeleted || query.deleted === true) ? { paranoid: false } : {})
        // 0929 用户拍板：管理列表（withDeleted）放开软删行可见（deletedAt 非空，前端「已删除」徽章 + 还原）；
        // 0929 进阶：deleted=true（筛软删行）隐含放开——否则 paranoid 默认过滤先吃掉 deletedAt 非空行恒查空；
        // C 端 publicScope 不传维持 paranoid 默认过滤。软删行恢复走 adminRestore（restore 清 deletedAt + 复位上架）
      }
    )
    // 嵌入标签（一次查询避免 N+1）
    const tagMap = await shareTagService.getTagsForShares((page.records as any[]).map(r => r.id))
    return {
      ...page,
      records: (page.records as any[]).map(r => {
        const plain = r.get({ plain: true }) as any
        return {
          ...plain,
          tags: tagMap.get(r.id) ?? [],
          // 2026-12-04 displayTitle 三端一致：优先 tmdb 正式名（mismatch/占位 meta 时降级），
          // 否则保守清洗 share.title；保留 title 原文供管理端/编辑场景消费
          displayTitle: displayTitleOf({
            shareTitle: plain.title,
            tmdbTitle: plain.tmdbMeta?.title,
            tmdbId: plain.tmdbMeta?.tmdbId,
            tmdbNotFound: plain.tmdbMeta?.notFound,
            aiReviewResult: plain.aiReviewResult
          })
        }
      })
    }
  }

  /**
   * C 端落地页聚合数据（公开，2026-09-29 用户需求「首页数据独立接口+非常快」）：
   * 背书统计与平台条一次拿齐（省一个 RTT）。
   *
   * 2026-11-20：改为读 cron_config 物化快照（dataClean 定时任务预计算）。
   * 2026-12-03 修复：生产 dataClean 走工作流版（内置版已停用）且漏了刷新快照节点，
   * 快照恒缺失 → 每次 platforms 都现场算全表 8s。快照读不到时改用进程内 SWR 兜底
   * （TTL 内直返/过期后台重算先返旧值/冷启动并发去重），慢查询退化为每 5 分钟最多一次。
   */
  async landingSummary(): Promise<LandingPayload> {
    const snapshot = await this.readLandingSnapshot()
    if (snapshot) return snapshot
    // 快照缺失（首次部署/刷新链路未生效）：SWR 兜底，避免每个访客都触发全表扫描
    return this.landingCache.getOrCompute(async () => {
      const data = await this.computeLandingSummary()
      await this.writeLandingSnapshot(data)
      return data
    })
  }

  /** 读取物化快照（cron_config key = 'landing_summary_snapshot'） */
  private async readLandingSnapshot(): Promise<LandingPayload | null> {
    try {
      const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
      const repo = new CronConfigRepository()
      // getJson 已解析过一次（历史代码又 JSON.parse 导致快照恒读不到），兼容两种形态并校验新 schema
      const raw = await repo.getJson<unknown>('landing_summary_snapshot', null)
      return parseLandingSnapshot(raw)
    } catch {
      return null
    }
  }

  /** 写入物化快照（供定时任务调用） */
  async refreshLandingSnapshot(): Promise<void> {
    const data = await this.computeLandingSummary()
    await this.writeLandingSnapshot(data)
    logInfo(`[ShareService] landingSummary 快照已刷新: totalShares=${data.stats.totalShares}, platforms=${data.platforms.length}`)
  }

  private async writeLandingSnapshot(data: LandingPayload) {
    try {
      const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
      const repo = new CronConfigRepository()
      await repo.setJson('landing_summary_snapshot', data, '落地页聚合快照（dataClean 定时刷新）')
    } catch (e) {
      logWarn(`[ShareService] landingSummary 快照写入失败: ${(e as Error).message}`)
    }
  }

  private async computeLandingSummary() {
    const [stats, platforms] = await Promise.all([this.shareRepo.stats(), this.shareRepo.countPlatformGroups()])
    // platformCount 不下放：前端「覆盖网盘平台」数字与平台条同源（platforms.length，
    // 0919 口径修复）；stats 的 distinct 全口径含 OTHER，与平台条条数自相矛盾
    return {
      // platformCount 与 /api/share/stats 同源（同一发 shareRepo.stats()），落进快照供 stats 复用
      stats: { totalShares: stats.totalShares, platformCount: stats.platformCount, movieCount: stats.movieCount },
      platforms
    }
  }

  /** C 端落地页统计（公开）：复用 landingSummary 快照/SWR，不再现场跑三发 COUNT（2026-12-03）。
   *  字段与口径不变：platformCount 为 distinct 全口径（含 OTHER），与平台条 platforms.length 不同源。 */
  async stats(): Promise<LandingPayload['stats']> {
    const summary = await this.landingSummary()
    return summary.stats
  }

  /** 平台筛选选项（公开口径）：库内实际有资源的平台 + 数量，供作品广场筛选下拉动态生成 */
  /**
   * C 端平台条（2026-10-04 列表接口极致优化第二轮）：countPlatformGroups 带 HAS_TREE
   * JSON 判定（fileTree 全列解析，20k 行全扫）实测 225-235ms/次——平台条容忍分钟级延迟，
   * 并入 landing SWR 缓存同一次重算（landingSummary 本就调它），TTL 内毫秒级
   */
  async listPlatforms() {
    const summary = await this.landingSummary()
    return summary.platforms
  }

  /** 管理端平台选项（0925）：全量口径，见 countPlatformGroupsAdmin */
  async listPlatformsAdmin() {
    return this.shareRepo.countPlatformGroupsAdmin()
  }

  /** 后台详情（不增加浏览量，保留管理字段；含软删行） */
  async adminDetail(id: string) {
    const share = await this.shareRepo.findById(id, { paranoid: false })
    if (!share) throw new BusinessError('分享不存在', 404)
    const data = share.toJSON() as any
    return {
      id: data.id,
      title: data.title,
      url: data.url,
      urlHash: data.urlHash,
      platform: data.platform,
      extractCode: data.extractCode,
      status: data.status,
      linkStatus: data.linkStatus,
      linkCheckedAt: data.linkCheckedAt,
      linkCheckReason: data.linkCheckReason,
      viewCount: data.viewCount,
      sourceType: data.sourceType,
      taskId: data.taskId,
      searchQuery: data.searchQuery,
      source: data.source,
      fileTree: data.fileTree,
      tmdbMeta: data.tmdbMeta,
      // 手动匹配标记（2026-10-03 手动匹配弹窗「当前匹配」区块依赖；此前投影漏带，
      // 弹窗经管理端详情刷新后解除绑定按钮恒不显示）
      manualMatch: data.manualMatch,
      createdAt: data.createdAt,
      updatedAt: data.updatedAt,
      deletedAt: data.deletedAt,
      tags: await shareTagService.getShareTags(id),
      // P5-8.6：详情页"包含作品"区数据从 film/map 投影（替代原 aiReviewResult.works JSON 字段）
      worksFilms: await this.shareRepo.findShareWorks(id),
      // 资源当前挂载的作品条目边（2026-10-03 手动匹配弹窗「当前匹配」区块数据源；
      // 与 C 端 detail 的 shareItems 同源 listShareItems），isPrimary=主绑定条目标注
      shareItems: (await shareItemService.listShareItems(id)).map(it => ({
        ...it,
        isPrimary: isPrimaryItemRow(it as unknown as Parameters<typeof isPrimaryItemRow>[0], data.tmdbMeta)
      }))
    }
  }

  /** R6 搜索建议（公开）：title LIKE 去重，仅回头部展示字段，LIMIT 10 */
  async suggest(kw: string) {
    const keyword = kw?.trim()
    if (!keyword) return []
    const rows = await this.shareRepo.findSuggestRows(keyword, 10)
    // 同名去重（同一作品多平台版本只出一条建议）
    const seen = new Set<string>()
    const out: any[] = []
    for (const row of rows) {
      const r = row.get({ plain: true }) as any
      if (seen.has(String(r.title).trim())) continue
      seen.add(String(r.title).trim())
      out.push({
        id: r.id,
        title: r.title,
        // 2026-12-04 displayTitle 三端一致：搜索建议也走保守清洗，避免短剧原始标题裸显
        displayTitle: displayTitleOf({
          shareTitle: r.title,
          tmdbTitle: r.tmdbMeta?.title,
          tmdbId: r.tmdbMeta?.tmdbId,
          tmdbNotFound: r.tmdbMeta?.notFound,
          aiReviewResult: r.aiReviewResult
        }),
        platform: r.platform,
        linkStatus: Number(r.linkStatus),
        year: r.tmdbMeta?.year ?? null,
        posterPath: r.tmdbMeta?.posterPath ?? null
      })
    }
    return out
  }

  /** JSON 投影安全解析：mysql2 对 JSON_EXTRACT/JSON_OBJECT 函数结果可能回字符串（与 JSON 列自动 parse 不同） */
  private parseJsonValue<T = unknown>(v: unknown): T | null {
    if (v == null) return null
    if (typeof v === 'object') return v as T
    if (typeof v === 'string') {
      try {
        return JSON.parse(v) as T
      } catch {
        return null
      }
    }
    return null
  }

  /** 归属键归一：tmdbId → 正整数字符串（非法返回 null） */
  private workKeyOf(tmdbId: unknown): string | null {
    const id = Math.floor(Number(tmdbId))
    return Number.isFinite(id) && id > 0 ? String(id) : null
  }

  /**
   * R3 作品聚合列表（公开）：按作品归属分组取代表行（活链 > 高浏览 > 稳定 id）。
   * 读口径（5.6 迁移 + P5-8.8 收尾）：三级模型（share_film_map + share_film），legacy JSON 灰度逃生口已下线。
   * 部署顺序⚠️：远程库三表为空，须先同步 DDL + 影子迁移再部署本口径，否则作品页为空。
   */
  async listWorks(query: { current?: number; size?: number; keyword?: string; sort?: string; platform?: string; genre?: string; country?: string; yearFrom?: number; yearTo?: number; tagIds?: string[] }) {
    return this.listWorksViaMap(query)
  }

  /** 解析标签/genre 公共入参（两种口径共用），返回规范化筛选；empty 非 null 表示标签筛出空集直接返回 */
  private async resolveWorksFilters(query: { current?: number; size?: number; keyword?: string; sort?: string; platform?: string; genre?: string; country?: string; yearFrom?: number; yearTo?: number; tagIds?: string[] }): Promise<{
    empty: { records: never[]; total: number; current: number; size: number; pages: number } | null
    taggedIds: string[] | undefined
    current: number
    size: number
    genre: string | undefined
  }> {
    const current = Math.max(1, Number(query.current) || 1)
    const size = Math.min(50, Math.max(1, Number(query.size)) || 20)
    // 标签 AND 筛选：资源需同时拥有全部给定标签（预解析为 id 集合传给仓储 SQL）
    let taggedIds: string[] | undefined
    if (query.tagIds?.length) {
      const resolved = await shareTagService.findShareIdsByAllTags(query.tagIds)
      if (!resolved?.length) {
        return { empty: { records: [], total: 0, current, size, pages: 0 }, taggedIds: undefined, current, size, genre: undefined }
      }
      taggedIds = resolved
    }
    // genre 白名单校验与列表口径一致，通过才下推 SQL
    const genre = query.genre?.trim()
    return {
      empty: null,
      taggedIds,
      current,
      size,
      genre: genre && (TMDB_GENRE_WHITELIST as readonly string[]).includes(genre) ? genre : undefined
    }
  }

  /**
   * 三级模型口径（5.6 读迁移默认）：归属 = share_film_map × share_film 的影片 tmdbId 集合，
   * 卡片元数据取该作品影片行（季 0 优先），不再读 tmdbMeta / aiReviewResult.works。
   * 多作品合集资源同时出现在它映射到的每部作品分组下（与 legacy 语义一致）。
   */
  private async listWorksViaMap(query: { current?: number; size?: number; keyword?: string; sort?: string; platform?: string; genre?: string; country?: string; yearFrom?: number; yearTo?: number; tagIds?: string[] }) {
    const { empty, taggedIds, current, size, genre } = await this.resolveWorksFilters(query)
    if (empty) return empty
    const country = query.country?.trim().toUpperCase() || undefined
    // rating（评分最高）是组级排序：按作品影片行 voteAverage 在内存排（评分在 share_film，share 表无此列），
    // 因此 rating 走全量路径；hot/createdAt 仍走分页快路径
    const order: 'hot' | 'createdAt' | 'rating' =
      query.sort === 'createdAt' ? 'createdAt' : query.sort === 'rating' ? 'rating' : 'hot'

    // 快路径（2026-09-19 实测优化）：无组级筛选时 schema 两段查询——share 分页主查询锁定当页资源
    // + map/film 关联批查（远程 97ms→150ms 级），总数轻量计数；带 genre/year/keyword 走全量路径（组级语义需看全组影片）。
    const kw = query.keyword?.trim().toLowerCase()
    const yearFrom = Math.floor(Number(query.yearFrom))
    const yearTo = Math.floor(Number(query.yearTo))
    const hasYear = (Number.isFinite(yearFrom) && yearFrom > 1900) || (Number.isFinite(yearTo) && yearTo > 1900)
    const fast = !genre && !country && !hasYear && !kw && order !== 'rating'

    if (fast) {
      const [shareRows, total] = await Promise.all([
        this.shareRepo.findWorkShareRows({ platform: query.platform, ids: taggedIds }, order, size, (current - 1) * size),
        this.shareRepo.countWorkGroups({ platform: query.platform, ids: taggedIds })
      ])
      const shareIds = shareRows.map((r) => String(r.id))
      const films = await this.shareRepo.findWorkFilmsByShares(shareIds)
      // 当页资源走同一套聚合逻辑：按资源聚合影片 → 按 tmdbId 分组 → 卡片
      const grouped = aggregateWorkRows(buildWorkInputRows(shareRows, films))
      return {
        records: grouped.list.map(({ rep, group, key, versionCount }) =>
          pluckWorkCard(rep, versionCount, {
            workMeta: group.meta ? { ...group.meta, tmdbId: Number(key) || group.meta.tmdbId } : null,
            coveredSeasons: [...group.seasons],
            totalSize: sumTotalSize(group.members)
          })
        ),
        total,
        current,
        size,
        pages: Math.ceil(total / size)
      }
    }

    // 全量路径（组级筛选 / rating 排序）：share 全量行 + 关联影片 → 内存分组 → 组级筛选 → 排序分页
    const shareRows = await this.shareRepo.findWorkShareRows({ platform: query.platform, ids: taggedIds }, order === 'rating' ? 'hot' : order)
    const films = await this.shareRepo.findWorkFilmsByShares(shareRows.map((r) => String(r.id)))
    const grouped = aggregateWorkRows(buildWorkInputRows(shareRows, films))

    // 作品维度筛选在分组后判定（组级语义）：作品的任一影片命中类型/年代/关键词才算命中。
    // 不下推 SQL 的原因：多作品合集资源会被任一影片的 EXISTS 拉进不相干分组（动作 296 虚高到 625 实测）。
    const groupList = grouped.list.filter(({ group }) => workGroupHit(group, genre, country, yearFrom, yearTo, kw))
    // 组间排序：rating=组作品评分（无评分垫底）/ 热度 / 收录时间
    groupList.sort((a, b) => {
      if (order === 'rating') {
        const av = a.group.meta?.voteAverage ?? -1
        const bv = b.group.meta?.voteAverage ?? -1
        return bv - av || (String(a.rep.id) < String(b.rep.id) ? -1 : 1)
      }
      if (order === 'createdAt') {
        return new Date(b.rep.createdAt).getTime() - new Date(a.rep.createdAt).getTime() || (String(a.rep.id) < String(b.rep.id) ? -1 : 1)
      }
      return Number(b.rep.viewCount) - Number(a.rep.viewCount) || (String(a.rep.id) < String(b.rep.id) ? -1 : 1)
    })

    const total = groupList.length
    const page = groupList.slice((current - 1) * size, (current - 1) * size + size)

    return {
      records: page.map(({ key, rep, group, versionCount }) =>
        pluckWorkCard(rep, versionCount, {
          workMeta: group.meta ? { ...group.meta, tmdbId: Number(key) || group.meta.tmdbId } : null,
          coveredSeasons: [...group.seasons],
          totalSize: sumTotalSize(group.members)
        })
      ),
      total,
      current,
      size,
      pages: Math.ceil(total / size)
    }
  }

  /**
   * R3 作品版本列表（公开）：同一作品的全部资源，活链优先。
   * 读口径（5.6 迁移 + P5-8.8 收尾）：三级模型（归属与头元数据/季覆盖全走 film/map），
   * legacy JSON 灰度逃生口已下线。一个资源含该作品多季时整体入列。
   */
  async workVersions(tmdbId: string) {
    const id = Math.floor(Number(tmdbId))
    if (!Number.isFinite(id) || id <= 0) throw new BusinessError('tmdbId 非法', 400)
    return this.workVersionsViaMap(id)
  }

  /** 三级模型口径：归属走 share_film_map，头元数据取作品影片行（季 0 优先），季覆盖走 film.seasonNumber */
  private async workVersionsViaMap(id: number) {
    const rows = await this.shareRepo.findWorkVersionRowsViaMap(id)
    const members = rows.map((r) => r.get({ plain: true }) as any)
    // 活链优先（viewCount 已序，仅按健康度稳定重排）
    members.sort((a, b) => (Number(b.linkStatus) === 1 ? 1 : 0) - (Number(a.linkStatus) === 1 ? 1 : 0))

    // 作品头信息：整剧/电影行（季 0）优先；该作品无影片行时版本列表本就为空
    const films = await this.shareRepo.findWorkFilms(id)
    const head = films.find((f) => Number(f.seasonNumber) === 0) ?? films[0] ?? null
    // 逐资源季覆盖：map 边指向该 tmdbId 各季影片的 seasonNumber（≥1）
    const coverage = await this.shareRepo.findWorkSeasonCoverage(id, members.map((m) => String(m.id)))
    const seasonsByShare = new Map<string, number[]>()
    for (const c of coverage) {
      const sn = Math.floor(Number(c.seasonNumber))
      if (!Number.isFinite(sn) || sn < 1) continue
      const arr = seasonsByShare.get(String(c.shareId)) ?? []
      arr.push(sn)
      seasonsByShare.set(String(c.shareId), arr)
    }

    return {
      tmdbId: id,
      // 季行兜底作头时剥掉「第 N 季」尾巴（与 legacy works 兜底口径一致）
      tmdbTitle: head ? String(head.title || '').replace(/\s*第\s*[0-9一二三四五六七八九十百]+\s*季\s*$/, '').trim() || null : null,
      year: head?.year ?? null,
      posterPath: head?.posterPath ?? null,
      rating: numOrNull(head?.voteAverage),
      ...(() => {
        const side = pickWorkSideMeta(head ? [head] : [], head, (head as any)?.mediaType)
        return {
          genres: side.genres,
          genreTags: side.genreTags,
          originCountries: side.originCountries,
          releaseDate: side.releaseDate,
          collectionName: side.collectionName,
          credits: side.credits,
          runtime: side.runtime,
          spokenLanguages: side.spokenLanguages
        }
      })(),
      versions: members.map((plain) => ({
        id: plain.id,
        title: plain.title,
        platform: plain.platform,
        // 版本卡复用 ResourceCard：同作品同图（影片行海报）
        posterPath: head?.posterPath ?? null,
        hasExtractCode: !!plain.extractCode,
        linkStatus: Number(plain.linkStatus),
        linkCheckedAt: plain.linkCheckedAt,
        viewCount: Number(plain.viewCount || 0),
        fileCount: plain.fileCountPath ?? null,
        /** 0922 T2.1：版本卡常显资源大小（fileTree.totalSize 投影） */
        totalSize: numOrNull(plain.totalSizePath),
        createdAt: plain.createdAt,
        /** TG 来源徽章（ResourceCard 消费） */
        source: plain.source ?? null,
        /** 该资源覆盖此作品的季（多季合集：[1,2,3]；空=整部/电影/未识别季） */
        coveredSeasons: (seasonsByShare.get(String(plain.id)) ?? []).sort((a, b) => a - b)
      }))
    }
  }

  // ========== item 化读路径（.docs/09-22 资源item化模型重构 步骤5；0923-item-normalize 规范化） ==========
  //
  // 数据源 = share_item（0923 规范化后为全站唯一条目实体，groupKey 唯一）+ share_item_map 关联边表，
  // 「资源包含哪些条目」由边表承载。首页 = 条目表直分页（total 精确）+ 当页批查成员资源拼卡，
  // 条目版本页 = 按 id/groupKey 查条目行 + 边表成员。无 item 的公开资源退回资源自身一组（id- 兜底键）。

  /**
   * R3-item 首页列表（公开）。0924 用户需求：首页聚合粒度=影片（同部影片多季条目合一卡）。
   * 2026-10-04 极致优化：重聚合（条目全扫+分组+热度）抽到 buildWorksAggregate 走 SWR 缓存
   * （实测单次 5.4s，三趟跨网大往返；landing 同款 stale-while-revalidate），本方法只剩
   * 内存筛选（kw/genre/年份/平台标签交集）+ 排序 + 切片 + 当页拼卡——热态毫秒级。
   * total=筛选后影片数（精确）。kw 搜条目 title/originalTitle（内存 contains）；
   * platform/tagIds 仍走 share 维度降维后按成员条目交集过滤。
   */
  async listItems(query: { current?: number; size?: number; keyword?: string; sort?: string; platform?: string; genre?: string; country?: string; yearFrom?: number; yearTo?: number; tagIds?: string[]; matchedOnly?: boolean }) {
    const { empty, taggedIds, current, size, genre } = await this.resolveWorksFilters(query)
    if (empty) return empty
    const country = query.country?.trim().toUpperCase() || undefined
    const order: 'hot' | 'createdAt' | 'rating' | 'random' =
      query.sort === 'createdAt' ? 'createdAt' : query.sort === 'rating' ? 'rating' : query.sort === 'random' ? 'random' : 'hot'
    const kw = query.keyword?.trim().toLowerCase() || undefined
    const yearFrom = Math.floor(Number(query.yearFrom))
    const yearTo = Math.floor(Number(query.yearTo))
    const hasYearFrom = Number.isFinite(yearFrom) && yearFrom > 1900
    const hasYearTo = Number.isFinite(yearTo) && yearTo > 1900

    // share 维度过滤降维：公开口径 share ids → 正常边 → 去重 itemIds 集合（任一环为空即空页）
    let itemIdsConstraint: Set<string> | undefined
    if (query.platform || taggedIds?.length) {
      const shareRows = (await Share.findAll({
        where: await this.shareRepo.buildPublicScopeWhere({
          ...(query.platform ? { platform: query.platform } : {}),
          ...(taggedIds?.length ? { id: { [Op.in]: taggedIds } } : {})
        }),
        attributes: ['id'],
        raw: true
      })) as any[]
      if (!shareRows.length) return { records: [], total: 0, current, size, pages: 0 }
      // 隐藏边随 requireOnline 闸门放行（与 works 聚合口径一致；worksAggregate 注释同源）
      const gatesForEdges = await getShareSearchGates()
      const edgeRows = (await ShareItemMap.findAll({
        where: {
          shareId: { [Op.in]: shareRows.map((r: any) => String(r.id)) },
          ...(gatesForEdges.requireOnline ? { status: 0 } : {})
        },
        attributes: ['itemId'],
        raw: true
      })) as any[]
      const itemIds = new Set(edgeRows.map((r: any) => String(r.itemId)))
      if (!itemIds.size) return { records: [], total: 0, current, size, pages: 0 }
      itemIdsConstraint = itemIds
    }

    const allWorks = await getWorksAggregate(this.shareRepo)

    // 内存筛选：平台/标签（成员条目交集）、genre（任一成员命中）、kw（条目 title/originalTitle contains）、年份（卡面 rep 年）
    // matchedOnly（落地页随机作品区）：只保留正确匹配到外部源的作品——代表条目 rep 的 externalSource
    // 非空且非 none 且 externalId 非空（与 buildWorkCards 输出卡片的同源判据），滤掉 t: 未匹配标题占位
    const works = allWorks.filter((w) => {
      if (query.matchedOnly) {
        const src = w.rep?.externalSource
        if (!src || src === 'none' || !w.rep?.externalId) return false
      }
      if (itemIdsConstraint && !w.items.some((it) => itemIdsConstraint!.has(String(it.id)))) return false
      if (genre && !w.items.some((it) => toGenreArray(it.genres).includes(genre!))) return false
      // 国家筛选：成员条目 originCountries（ISO 3166-1 码）任一命中
      if (country && !w.items.some((it) => toGenreArray(it.originCountries).includes(country!))) return false
      if (kw && !w.items.some((it) => String(it.title).toLowerCase().includes(kw) || String(it.originalTitle ?? '').toLowerCase().includes(kw))) return false
      const repYear = Number(w.rep.year)
      if ((hasYearFrom && (!Number.isFinite(repYear) || repYear < yearFrom)) || (hasYearTo && (!Number.isFinite(repYear) || repYear > yearTo))) return false
      return true
    })

    // 排序：rating=卡面评分（无分垫底）/ createdAt=成员最新收录 / hot=成员热度求和；并列按 workKey 稳定序
    // random=落地页随机区：works 已是 filter 产生的新数组（非缓存本体），Fisher-Yates 原地洗牌即可，
    // 每次请求批内随机；作品量级千级、单次取 8，无 DB / 大排序开销
    if (order === 'random') {
      for (let i = works.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        ;[works[i], works[j]] = [works[j], works[i]]
      }
    } else {
      works.sort((a, b) => {
        if (order === 'rating') {
          const av = a.rep.voteAverage == null ? -1 : Number(a.rep.voteAverage)
          const bv = b.rep.voteAverage == null ? -1 : Number(b.rep.voteAverage)
          return bv - av || (a.workKey < b.workKey ? -1 : 1)
        }
        if (order === 'createdAt') {
          return new Date(b.latestCreatedAt ?? 0).getTime() - new Date(a.latestCreatedAt ?? 0).getTime() || (a.workKey < b.workKey ? -1 : 1)
        }
        return b.hot - a.hot || (a.workKey < b.workKey ? -1 : 1)
      })
    }

    const total = works.length
    const records = await buildWorkCards(works.slice((current - 1) * size, (current - 1) * size + size))
    return { records, total, current, size, pages: Math.ceil(total / size) }
  }

  /**
   * R3-item 条目版本列表（公开，0923 规范化条目实体版）：findItemByKey（32hex→按 id，否则按 groupKey）
   * 直查条目行，头元数据全从条目行取；边表 → 公开口径成员资源行。版本卡字段与旧实现对齐（ResourceCard 复用）。
   */
  async itemVersions(groupKey: string) {
    return this.itemVersionsByScope(groupKey, false)
  }

  /**
   * 影片版本列表·管理端口径（0925 管理员操作组配套）：与公开口径同键解析、同条目/边筛选
   * （条目隐藏与边解绑是条目管理页的策展语义，不在本接口放宽），只放宽资源行口径——
   * 下架/无树成员可见（软删仍排除），版本行带 status 供前端「已下架」徽章与操作组刷新。
   */
  async adminItemVersions(groupKey: string) {
    return this.itemVersionsByScope(groupKey, true)
  }

  /**
   * :key 即作品 id（workId，32hex）——验证作品存在且有正常状态的条目背书，返回 workId。
   * 2026-12-10 身份不可变改造：作品身份从派生的 groupKey 迁移到 share_work.id，
   * 旧的 t:/e:/条目 id/完整组键多轨解析与别名链全部移除（用户拍板"旧的不必考虑"）。
   * 只有 share_work 存在、且至少有一个 status=0 成员条目的作品才算有效，防止空作品 200。
   */
  private async verifyWorkId(workId: string): Promise<string | null> {
    if (!/^[0-9a-f]{32}$/i.test(workId)) return null
    const work = await ShareWork.findOne({
      where: { id: workId, status: 0 },
      attributes: ['id'],
      raw: true
    })
    if (!work) return null
    const member = await ShareItem.findOne({
      where: { workId, status: 0 },
      attributes: ['id'],
      raw: true
    })
    return member ? workId : null
  }

  /**
   * 作品卡右键「重新匹配 TMDB」用：workId → 该作品的全部网盘资源与绑定边。
   * 按 workId 精确查成员条目（2026-12-10 身份改造），读路径口径与 itemVersionsByScope 一致。
   */
  async resolveShareIdsByWorkKey(workId: string): Promise<{
    workId: string
    shareIds: string[]
    representativeShareId: string | null
    edges: Array<{ id: string; itemId: string; shareId: string; evidence: unknown; contentConfidence: number | null; status: number }>
  }> {
    if (workId.startsWith('id-')) {
      const shareId = workId.slice(3)
      const rows = await ShareItemMap.findAll({
        where: { shareId },
        attributes: ['id', 'itemId', 'shareId', 'evidence', 'contentConfidence', 'status'],
        raw: true
      }) as any[]
      return {
        workId,
        shareIds: [shareId],
        representativeShareId: shareId,
        edges: rows.map(r => ({
          id: String(r.id), itemId: String(r.itemId), shareId: String(r.shareId),
          evidence: r.evidence ?? null, contentConfidence: r.contentConfidence ?? null, status: Number(r.status ?? 0)
        }))
      }
    }

    const validWorkId = await this.verifyWorkId(workId)
    if (!validWorkId) throw new BusinessError('作品不存在或暂无资源', 404)
    const memberItems = await ShareItem.findAll({
      where: { workId: validWorkId, status: 0 },
      attributes: ['id'],
      raw: true
    }) as any[]
    if (!memberItems.length) throw new BusinessError('作品不存在或暂无资源', 404)

    const itemIds = memberItems.map(m => String(m.id))
    const rows = await ShareItemMap.findAll({
      where: { itemId: { [Op.in]: itemIds } },
      attributes: ['id', 'itemId', 'shareId', 'evidence', 'contentConfidence', 'status'],
      raw: true
    }) as any[]
    const edges = rows.map(r => ({
      id: String(r.id), itemId: String(r.itemId), shareId: String(r.shareId),
      evidence: r.evidence ?? null, contentConfidence: r.contentConfidence ?? null, status: Number(r.status ?? 0)
    }))
    const shareIds = [...new Set(edges.map(e => e.shareId))]
    return { workId: validWorkId, shareIds, representativeShareId: shareIds[0] ?? null, edges }
  }

  private async itemVersionsByScope(workId: string, forAdmin: boolean) {
    // 读缓存（shared/worksCache，TTL 60s + 写路径同源失效）：键用原始入参，
    // 命中时连身份校验一并省掉；C 端/管理端口径不同，scope 入键
    const cacheKey = `${forAdmin ? 'admin' : 'pub'}|${workId}`
    const cached = getVersionsCache(cacheKey)
    if (cached) return cached.data
    // 兜底组（无 item 资源）：单资源自成一版，无作品身份，workId 用 id- 键占位
    if (workId.startsWith('id-')) {
      const shareId = workId.slice(3)
      const rows = forAdmin
        ? await this.shareRepo.findWorkMemberRows([shareId], { publicScope: false })
        : await this.shareRepo.findWorkShareRows({ ids: [shareId] }, 'hot')
      if (!rows.length) throw new BusinessError('作品不存在或暂无资源', 404)
      const r = rows[0]
      const meta = (r.tmdbMeta && typeof r.tmdbMeta === 'object' ? r.tmdbMeta : null) as any
      const payload = {
        workId,
        groupKey: workId,
        canonicalUrl: `/share/work/${workId}`,
        title: meta?.title || r.title,
        kind: meta?.mediaType || 'other',
        seasonNumber: 0,
        externalSource: Number(meta?.tmdbId) > 0 ? 'tmdb' : null,
        externalId: Number(meta?.tmdbId) > 0 ? String(meta.tmdbId) : null,
        year: meta?.year ?? null,
        posterPath: meta?.posterPath ?? null,
        rating: numOrNull(meta?.voteAverage),
        overview: meta?.overview || null,
        versions: rows.map((plain) => ({
          id: String(plain.id),
          title: meta?.title || plain.title,
          platform: plain.platform,
          posterPath: meta?.posterPath ?? null,
          hasExtractCode: !!plain.extractCode,
          linkStatus: Number(plain.linkStatus),
          linkCheckedAt: plain.linkCheckedAt,
          viewCount: Number(plain.viewCount || 0),
          fileCount: plain.fileCountPath ?? null,
          totalSize: numOrNull(plain.totalSizePath),
          createdAt: plain.createdAt,
          /** TG 来源徽章（ResourceCard 消费） */
          source: plain.source ?? null,
          status: Number(plain.status ?? 0)
        }))
      }
      setVersionsCache(cacheKey, payload)
      return payload
    }
    // 作品身份校验（2026-12-10）：:key 即 workId，验存在且有正常成员
    const validWorkId = await this.verifyWorkId(workId)
    if (!validWorkId) throw new BusinessError('作品不存在或暂无资源', 404)

    // 作品的全部季条目（按 workId 精确查，替代旧的 groupKey LIKE 前缀）→ 边并集 → 成员资源行
    const memberItems = (await ShareItem.findAll({
      where: { workId: validWorkId, status: 0 },
      attributes: ['id', 'groupKey', 'title', 'kind', 'seasonNumber', 'externalSource', 'externalId', 'year', 'posterPath', 'voteAverage', 'overview', 'matchStatus', 'genres', 'originCountries', 'releaseDate', 'extraMeta'],
      raw: true
    })) as any[]
    if (!memberItems.length) throw new BusinessError('作品不存在或暂无资源', 404)
    const rep = pickWorkMeta(memberItems)
    const versions = await buildWorkVersions(this.shareRepo, memberItems, rep, forAdmin)
    // 作品侧元数据（2026-12-10）：演职员/片长/语言/分类/地区/上映日，按代表条目→其余成员取首个非空
    const side = pickWorkSideMeta(memberItems, rep, rep?.kind)

    const payload = {
      // 身份字段：workId 恒定；groupKey 取代表条目当前键（可变，仅内部/兼容展示）
      workId: validWorkId,
      groupKey: String(rep?.groupKey ?? ''),
      canonicalUrl: `/share/work/${validWorkId}`,
      title: rep?.title ?? null,
      kind: rep?.kind ?? 'other',
      seasonNumber: 0,
      externalSource: rep?.externalSource && rep.externalSource !== 'none' ? rep.externalSource : null,
      externalId: rep?.externalId || null,
      year: rep?.year ?? null,
      posterPath: rep?.posterPath ?? null,
      rating: numOrNull(rep?.voteAverage),
      overview: rep?.overview || null,
      genres: side.genres,
      genreTags: side.genreTags,
      originCountries: side.originCountries,
      releaseDate: side.releaseDate,
      collectionName: side.collectionName,
      credits: side.credits,
      runtime: side.runtime,
      spokenLanguages: side.spokenLanguages,
      versions
    }
    setVersionsCache(cacheKey, payload)
    return payload
  }

  /** R7 榜单（公开）：hot=作品热度；weekly=近 7 天上新。聚合口径与首页作品卡一致，不按网盘资源重复出榜 */
  async rank(type: 'hot' | 'weekly' = 'hot', limit = 20) {
    const allWorks = await getWorksAggregate(this.shareRepo)
    const cutoff = Date.now() - 7 * 86400000
    const works = type === 'weekly'
      ? allWorks.filter((work) => new Date(work.latestCreatedAt ?? 0).getTime() >= cutoff)
      : allWorks

    works.sort((a, b) => {
      if (type === 'weekly') {
        const timeDiff = new Date(b.latestCreatedAt ?? 0).getTime() - new Date(a.latestCreatedAt ?? 0).getTime()
        return timeDiff || b.hot - a.hot || a.workKey.localeCompare(b.workKey)
      }
      return b.hot - a.hot || a.workKey.localeCompare(b.workKey)
    })

    const maxRows = Math.min(50, Math.max(1, limit))
    const seen = new Set<string>()
    const result: Array<Record<string, any>> = []

    for (const work of works) {
      const rep = (work.rep ?? {}) as Record<string, any>
      const item = (work.items?.[0] ?? rep) as Record<string, any>
      const member = (work.members?.[0] ?? {}) as Record<string, any>
      const title = String(rep.title || item.title || work.workTitle || '')
      const displayTitle = displayTitleOf({
        shareTitle: title,
        aiReviewResult: rep.aiReviewResult ?? item.aiReviewResult
      })
      const year = rep.year ?? item.year ?? null
      const key = normalizeItemTitle(displayTitle || title).toLowerCase()
      if (!key || seen.has(key)) continue
      seen.add(key)

      result.push({
        rank: result.length + 1,
        id: String(rep.id || item.id || work.workId),
        workId: work.workId,
        title,
        displayTitle,
        platform: String(member.platform || rep.platform || item.platform || ''),
        viewCount: Number(work.hot || 0),
        createdAt: work.latestCreatedAt,
        year,
        posterPath: rep.posterPath ?? item.posterPath ?? null,
        // 评分存于 voteAverage（与 pluckWorkCard 同源修正；rating 字段不存在恒 null）
        rating: numOrNull(rep.voteAverage ?? item.voteAverage)
      })

      if (result.length >= maxRows) break
    }

    return result
  }

  // ========== detail / reportView / publicViewByHash / 管理端写路径（职责E 实现 2026-10-27 拆至
  // ./adminMutate，注释随实现迁移；此处仅 facade 委托，公开方法名/签名/返回值不变，shareRepo 注入） ==========

  async detail(id: string) {
    return detail(this.shareRepo, id)
  }

  async reportView(id: string) {
    return reportView(this.shareRepo, id)
  }

  async adminSetStatus(id: string, status: number) {
    return adminSetStatus(this.shareRepo, id, status)
  }

  async adminRemove(id: string) {
    return adminRemove(this.shareRepo, id)
  }

  async adminBatchRemove(ids: string[]) {
    return adminBatchRemove(this.shareRepo, ids)
  }

  async adminBatchRestore(ids: string[]) {
    return adminBatchRestore(this.shareRepo, ids)
  }

  async adminHardDelete(id: string) {
    return adminHardDelete(this.shareRepo, id)
  }

  async adminBatchHardDelete(ids: string[]) {
    return adminBatchHardDelete(this.shareRepo, ids)
  }

  async adminRestore(id: string) {
    return adminRestore(this.shareRepo, id)
  }

  async publicViewByHash(urlHash: string): Promise<Share | null> {
    return publicViewByHash(this.shareRepo, urlHash)
  }

  async adminBatchSetStatus(ids: string[], status: number) {
    return adminBatchSetStatus(this.shareRepo, ids, status)
  }
}

export const shareService = new ShareService()
