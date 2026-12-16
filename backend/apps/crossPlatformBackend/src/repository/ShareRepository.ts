/**
 * Share Repository
 *
 * Story: 1-3-repository-layer (Task 3)
 * 业务方法（搜刮 / 计数维护 / 自动下架）留 ShareService
 */

import { Op, literal, QueryTypes, FindOptions, Sequelize, Transaction } from 'sequelize'
import { BaseRepository } from './BaseRepository'
import type { PaginationOptions, PaginationResult } from '@/types/common'
import Share from '@/schema/share/Share'
import ShareFilm from '@/schema/share/ShareFilm'
import ShareFilmMap from '@/schema/share/ShareFilmMap'
import { SHARE_STATUS, SHARE_SOURCE_TYPE, PUBLIC_SOURCE_TYPES, LINK_STATUS, NOT_FOUND_RETRY_MS, TREE_CAPABLE_PLATFORMS } from '@/config/shareEnums'

/** 每轮刮削里给「超期查无重扫」的名额上限（新资源永远优先占满，重扫只吃剩余额度） */
const RETRY_BATCH = 100
import { buildKeywordCondition } from '@/service/Share/ShareService/query'
import { getShareSearchGates } from '@/service/Share/shared/searchGates'
import type { PublicScopeGates } from '@/service/Share/shared/searchGates'

/** R11 健康度原始统计（聚合行为与口径见 collectHealthStats） */
export interface ShareHealthRawStats {
  byPlatformRows: Array<{ platform: string; total: number; valid: number; hasTree: number; hasMeta: number }>
  statusRows: Array<{ linkStatus: number; c: number }>
  sourceRows: Array<{ sourceType: string; c: number }>
  extractCount: number
  tmdbMissing: number
  notFoundStale: number
  liveNoTree: number
}

export default class ShareRepository extends BaseRepository<Share> {
  constructor() {
    super(Share)
  }

  /** 按 where 查单条（service 下沉用：urlHash 预检查 / 分类校验等） */
  async findOneWhere(where: Record<string, any>): Promise<Share | null> {
    return this.model.findOne({ where } as any)
  }

  /** 按 where 更新（service 下沉用：tmdbMeta 快照写 / 定向修数），返回影响行数 */
  async updateWhere(data: Record<string, any>, where: Record<string, any>): Promise<number> {
    const [affected] = await this.model.update(data, { where } as any)
    return affected || 0
  }

  /**
   * 批量恢复软删行（paranoid restore 只命中 deletedAt 非空的行，活行自然跳过），返回恢复行数。
   * Model.restore 不回传 affected 行数，先按软删态 count 取数（paranoid:false 穿透删除过滤）
   */
  async restoreByIds(ids: string[]): Promise<number> {
    const restored = await this.model.count({
      where: { id: ids, deletedAt: { [Op.ne]: null } },
      paranoid: false
    } as any)
    if (!restored) return 0
    await this.model.restore({ where: { id: ids } } as any)
    return restored as unknown as number
  }

  /** C 端公开页：按 urlHash 取上架行；null = 不存在或已下架（2026-10-27 分层收敛，controller 不再直连 db） */
  async findOnlineByHash(urlHash: string): Promise<Share | null> {
    return this.model.findOne({ where: { urlHash, status: SHARE_STATUS.ONLINE } } as any)
  }

  /** 浏览量原子 +1（避免并发丢计数，C 端公开页/详情页共用；transaction 由调用方事务传入） */
  async incrementViewCount(id: string, transaction?: Transaction): Promise<void> {
    await this.model.increment('viewCount', { by: 1, where: { id }, transaction } as any)
  }

  /**
   * 列表分页快路径（2026-10-04 列表接口极致优化，works 聚合同款「子查询分页+轻量 COUNT」模式）：
   *
   * 管理端默认口径 sourceType IN ('crawl','import') 是双值 range——任何含 IN 的 WHERE 都无法
   * 用组合索引做全局有序输出，此前每击都对 1.4 万胖行（tmdbMeta JSON ~1-2KB/行）做
   * 扫描+filesort，冷 buffer pool 时 = 读盘 ~30MB，实测服务端最好 207ms、尾延迟 1.6-2.2s。
   *
   * 三段式把胖行处理压缩到最终 20 行：
   * ① COUNT 与 ②「只查 id」并行——id 查询可被 (sourceType,筛选列,createdAt,id) 组合索引
   *    完全覆盖（Using index），filesort 仅作用于微缩索引键，冷池也无大 IO；
   * ③ 按 20 个 id 取胖行（PK 点查，含 JSON_REMOVE 瘦身后的 tmdbMeta），按 ① 的 id 序还原。
   *
   * 与 paginate 结果形状一致（records/total/current/size/pages）；两阶段间无事务——
   * 并发写入最多造成本页少一行（浏览态可接受），不做补偿重试
   */
  async listParallel(
    options: PaginationOptions,
    findOptions?: FindOptions & {
      /** 优化器 hint：强制 COUNT/分页 id 查询走指定覆盖索引（见 ShareService.list publicScope 分支） */
      forceIndex?: string
    }
  ): Promise<PaginationResult<Share>> {
    const { current, size } = options
    const offset = (current - 1) * size
    const { where, order, paranoid, forceIndex, ...rest } = (findOptions ?? {}) as any
    const phaseOptions = { where, order, ...(paranoid !== undefined ? { paranoid } : {}) }
    // 聚合 count 不带 order：ONLY_FULL_GROUP_BY 下聚合查询 ORDER BY 非聚合列报 1140
    const countOptions = { where, ...(paranoid !== undefined ? { paranoid } : {}) }
    // 2026-10-11：优化器对 IN(sourceType)+ORDER BY createdAt 的权衡总选 idx_share_status_createdAt
    // （9.4k 行逐行回表判 hasTree/sourceType/deletedAt，撞 fileTree/tmdbMeta 大 JSON 行页 → 内网 4.8s）。
    // Sequelize TableHints 不含 index hint，经 attributes literal 注入 MySQL /*+ INDEX() */：
    // 覆盖索引令 WHERE+排序+id 全在索引内零回表（deletedAt 2026-10-11 晚已入索引第 6 列——
    // 此前软删过滤每候选行回表读胖行，451 候选实测 123ms，索引内求值后 0.58ms）。
    // 索引为带外 DDL（hasTree 生成列同款惯例，见 .temp/work-empty-12755/），不在 schema 注册。
    // hint 表名必须用 Sequelize 生成的别名（FROM `share` AS `Share`），小写表名会静默忽略
    const alias = this.model.name
    const hint = forceIndex ? `/*+ INDEX(\`${alias}\` \`${forceIndex}\`) */ ` : ''
    const [countRaw, idRows] = await Promise.all([
      forceIndex
        ? this.model
            .findOne({
              ...countOptions,
              attributes: [[literal(`${hint}COUNT(*)`), 'n']],
              raw: true,
            })
            .then((row: any) => Number(row?.n ?? 0))
        : this.model.count(countOptions as any),
      this.model.findAll({
        ...phaseOptions,
        attributes: forceIndex ? [[literal(`${hint}\`${alias}\`.\`id\``), 'id']] : ['id'],
        limit: size,
        offset,
      } as any),
    ])
    const count = Number(countRaw)
    const ids = idRows.map((r: any) => String(r.id))
    if (!ids.length) {
      return { records: [], total: count, current, size, pages: Math.ceil(count / size) }
    }
    const fatRows = (await this.model.findAll({
      where: { id: { [Op.in]: ids } },
      ...(paranoid !== undefined ? { paranoid } : {}),
      ...rest
    } as any)) as Share[]
    const byId = new Map(fatRows.map(r => [String(r.get('id')), r]))
    const records = ids.map(id => byId.get(id)).filter(Boolean) as Share[]
    return {
      records,
      total: count,
      current,
      size,
      pages: Math.ceil(count / size)
    }
  }

  /** 查待 TMDB 富化的行（tmdbMeta 为空且非手动匹配，最新优先；批量富化扫表用） */
  async findNeedEnrichMeta(limit: number): Promise<Share[]> {
    // manualMatch=true 表示等人工处理，自动富化永不触碰——否则这些行占住 createdAt DESC
    // 队头，被 enrichShareLazy 逐条拒绝，触发 batchEnrich 连续失败早停（2026-09-10 实锤 54 条堵队）
    return this.model.findAll({
      where: { tmdbMeta: null, manualMatch: false } as any,
      limit,
      order: [['createdAt', 'DESC']]
    } as any)
  }

  // ========== R3/R5/R6/R7 公开口径查询（2026-09-10） ==========
  //
  // 公开口径约定（C 端浏览）：crawl 来源 + ONLINE 上架 + HAS_TREE 文件树门槛。
  // HAS_TREE 的 SQL/JSON 双判无 ORM 表达，以局部 literal 收敛在本仓储层，
  // Service 层只做业务编排不摸查询细节（backend-service-dev：Service 禁写 SQL）。

  /**
   * 组装公开口径 where（rank/listWorks/suggest 等共用）。
   * 来源 = 配置化闸门（2026-11-19 ShareSearchGateService）：默认 crawl + import（excel 批量收录的内容资源
   * 可由设置页追加）；manual 测试行恒排除。
   * HAS_TREE 门槛对 MAGNET 豁免——磁力/电驴资源没有文件树，靠发布名识别出 item（0923 excel 收录需求）；
   * 0928 洗刷上架口径演进：有条目边的无树网盘资源同样可见（item 化时代 HAS_TREE 的内容可见性
   * 职责已由条目边承担，有边=内容已被识别；EXISTS 走 idx_share_item_map_shareId 单列索引）。
   * 2026-11-19：三道闸门可配置（gates 缺省 = 异步读 ShareSearchGateService 30s 缓存，失败回默认口径）；
   * hasTree 关闭时 MAGNET/边豁免随门槛一起消失（门槛本身已放开，豁免失去意义）。
   * 软删 deletedAt IS NULL 由 paranoid 全局生效，不属可配置闸门。
   */
  buildPublicScopeWhereSync(extra: Record<string | symbol, any> = {}, gates: PublicScopeGates): Record<string | symbol, any> {
    // extra 自带 Op.and 时（如 listWorks 的业务筛选）保留合并，展开覆盖会丢业务条件
    const { [Op.and]: extraAnd, ...rest } = extra
    const where: Record<string | symbol, any> = {
      sourceType: { [Op.in]: gates.sourceTypes.length ? [...gates.sourceTypes] : [...PUBLIC_SOURCE_TYPES] },
      ...(gates.requireOnline ? { status: SHARE_STATUS.ONLINE } : {}),
      // HAS_TREE 门槛（2026-10-04 生成列化）：hasTree 为 STORED 生成列（写入时维护，
      // SQL NULL 与 JSON null 都算无树）——替代 fileTree JSON 全列解析（~90MB/次全表地板）。
      // 磁力/有条目边资源无树可用，平台豁免（Op.or 顶层放，rest 展开不会覆盖它——调用方只传 platform/ids 等平键）
      ...(gates.requireHasTree
        ? {
            [Op.or]: [
              literal('`share`.`hasTree` = 1'),
              { platform: 'MAGNET' },
              // 表名硬编码 'share'/'share_item_map' 与 schema tableName 同步维护
              literal("EXISTS (SELECT 1 FROM share_item_map sm WHERE sm.shareId = `share`.`id` AND sm.status = 0)")
            ]
          }
        : {}),
      ...rest
    }
    if (extraAnd != null) {
      where[Op.and] = Array.isArray(extraAnd) ? [extraAnd].flat() : [extraAnd]
    }
    return where
  }

  /**
   * 闸门口径（PublicScopeGates 接口声明在文件底部 export，避免 repo → service 类依赖——
   * 仅类型引用 shared 纯模块）
   */
  async buildPublicScopeWhere(extra: Record<string | symbol, any> = {}): Promise<Record<string | symbol, any>> {
    const gates = await getShareSearchGates()
    return this.buildPublicScopeWhereSync(extra, gates)
  }

  /** 公开口径行查询（listWorks/rank 等共用；order/limit 由调用方给定）。2026-11-19 闸门变异步读取 */
  async findPublicScopeRows(extra: Record<string | symbol, unknown> = {}, order: any[] = [['viewCount', 'DESC'], ['id', 'ASC']], limit?: number) {
    return this.model.findAll({
      where: await this.buildPublicScopeWhere(extra),
      order,
      // 显式瘦列：fileTree 平均 7.8KB/行、4.2 万行约 316MB，曾被 filesort 一起拖回导致热度榜 503。
      // 榜单只展示标题/热度/时间和 TMDB/AI 元数据投影，不读 fileTree。
      attributes: [
        'id', 'title', 'platform', 'viewCount', 'createdAt', 'tmdbMeta', 'aiReviewResult'
      ],
      ...(limit != null ? { limit } : {})
    } as any)
  }

  // ========== works 驱动作品聚合（2026-09-15，瘦身投影） ==========
  //
  // 背景：aiReviewResult.works（每作品全量 TMDB 元数据）入库后，公开口径全行传输
  // 单请求可达数百 MB（3000+ 行 × 重 JSON，实测 listWorks 98s+ 超时）。
  // 作品归属判定只需要「tmdbId/季号数字数组 + 卡片元数据子集」——统一在本仓储层
  // 用 JSON 路径投影瘦身，Service 层不摸查询细节。

  /**
   * 作品聚合行（三级模型口径，5.6 读迁移）：schema 查询两段式——
   * ① share 主查询（公开口径 + 平台/标签筛选，排序分页由调用方控制）
   * ② map/film 关联批查（findWorkFilmsByShares）
   * Service 层按资源聚合平行行后分组。作品维度筛选（keyword 原名/genre/year）是组级语义，
   * 必须在 Service 层分组后按组自身影片判定（多作品合集资源会被任一影片的 EXISTS 拉进不相干分组）。
   */
  async findWorkShareRows(
    filters: { platform?: string; ids?: string[] },
    order: 'hot' | 'createdAt' = 'hot',
    limit?: number,
    offset?: number
  ) {
    const rows = await this.model.findAll({
      where: await this.buildPublicScopeWhere({
        ...(filters.platform ? { platform: filters.platform } : {}),
        ...(filters.ids && filters.ids.length > 0 ? { id: { [Op.in]: filters.ids } } : {})
      }),
      order: order === 'createdAt' ? [['createdAt', 'DESC'], ['id', 'ASC']] : [['viewCount', 'DESC'], ['id', 'ASC']],
      // 2026-12-02：显式瘦列。旧写法 attributes.include 等价 SELECT *，
      // 在 4.2 万行上按 viewCount 排序会把 fileTree/aiReviewResult 大 JSON 塞进 filesort，
      // 直接触发 MySQL「Out of sort memory」使 /api/share/works 500。卡片实际只用下列 10 列。
      attributes: [
        'id', 'title', 'platform', 'extractCode', 'linkStatus', 'linkCheckedAt', 'viewCount', 'createdAt',
        // 2026-10-04 生成列化：读真列替代 fileTree JSON 全列解析
        [Sequelize.literal('`treeFileCount`'), 'fileCountPath'],
        [Sequelize.literal('`treeTotalSize`'), 'totalSizePath']
      ],
      ...(limit != null ? { limit } : {}),
      ...(offset != null && offset > 0 ? { offset } : {})
    } as any)
    return rows.map((r) => r.get({ plain: true }) as Record<string, any>)
  }

  /**
   * findWorkShareRows 的聚合构建变体（2026-10-04）：全量 id 集（数千行）用——
   * 显式瘦列 + raw，剔除 fileTree/tmdbMeta 大 JSON 的跨网传输（带列全量版在 8k 行上
   * 传输可达百 MB 级，实测冷构建 247s）；fileCount/totalSize 仍由 DB 端 JSON_EXTRACT 出标量。
   * 只含 buildWorkCards 需要的字段（platform/extractCode/linkStatus/viewCount/createdAt 等）
   */
  async findWorkShareRowsThin(ids: string[]) {
    if (!ids.length) return [] as Array<Record<string, any>>
    const rows = await this.model.findAll({
      where: await this.buildPublicScopeWhere({ id: { [Op.in]: ids } }),
      attributes: {
        exclude: ['fileTree', 'tmdbMeta'],
        include: [
          // 2026-10-04 生成列化：读真列替代 fileTree JSON 全列解析
          [Sequelize.literal('`treeFileCount`'), 'fileCountPath'],
          [Sequelize.literal('`treeTotalSize`'), 'totalSizePath']
        ]
      },
      raw: true
    } as any)
    return rows as Array<Record<string, any>>
  }

  /**
   * 影片详情页成员资源行（0924 用户需求：条目详情不再下钻，版本卡直接外跳网盘链接 +
   * 按「内容文件大小之和」排序）：在 findWorkShareRows 投影上追加 url/extractCode/fileTree 整列——
   * fileTree 供 Service 走 evidence 路径汇总该影片在资源内的内容体积（资源总大小≠该影片体积，
   * 多作品合集资源会虚高），只在本查询用，首页拼卡仍走 findWorkShareRows 轻投影。
   */
  async findWorkMemberRows(ids: string[], opts?: { publicScope?: boolean }) {
    if (!ids.length) return [] as Array<Record<string, any>>
    const rows = await this.model.findAll({
      // publicScope=false（管理端口径）：只按 id 圈行，放宽在线/有树门槛（下架、无树资源可见），
      // 软删行仍由 paranoid 默认排除；投影本就含全列（含 status），管理端排序/徽章直接读
      where:
        opts?.publicScope === false
          ? { id: { [Op.in]: ids } }
          : await this.buildPublicScopeWhere({ id: { [Op.in]: ids } }),
      attributes: {
        include: [
          [Sequelize.fn('JSON_EXTRACT', Sequelize.col('fileTree'), Sequelize.literal("'$.fileCount'")), 'fileCountPath'],
          [Sequelize.fn('JSON_EXTRACT', Sequelize.col('fileTree'), Sequelize.literal("'$.totalSize'")), 'totalSizePath']
        ]
      }
    } as any)
    return rows.map((r) => r.get({ plain: true }) as Record<string, any>)
  }

  /** map × film 关联批查：一批资源的影片行（一资源多影片平行行；无映射的资源缺席） */
  async findWorkFilmsByShares(shareIds: string[]) {
    if (shareIds.length === 0) return [] as Array<{
      shareId: string
      tmdbId: number
      seasonNumber: number
      title: string
      originalTitle: string | null
      genres: string[] | null
      originCountries: string[] | null
      posterPath: string | null
      year: number | null
      voteAverage: number | null
      mediaType: string
      source: string | null
      contentTypeSource: string | null
    }>
    const maps = await ShareFilmMap.findAll({
      where: { shareId: { [Op.in]: shareIds } },
      attributes: ['shareId', 'filmId']
    })
    if (!maps.length) return []
    const films = await ShareFilm.findAll({
      where: { id: { [Op.in]: [...new Set(maps.map((m) => m.filmId))] } },
      // 2026-12-08 作品卡短剧衔接：带出 mediaType/source/contentTypeSource，供 buildWorkCards
      // 精确放行回填的 tv 规则短剧伪 ID（source=rule+contentTypeSource=code），
      // 历史 movie 课件/非影视伪 ID 仍被 tid>0 过滤挡住，避免 M5-3 垃圾边回潮
      attributes: ['id', 'tmdbId', 'seasonNumber', 'title', 'originalTitle', 'genres', 'originCountries', 'posterPath', 'year', 'voteAverage', 'mediaType', 'source', 'contentTypeSource']
    })
    const filmById = new Map(films.map((f) => [f.get({ plain: true }).id as string, f.get({ plain: true })]))
    return maps
      .map((m) => {
        const plain = m.get({ plain: true }) as any
        const f = filmById.get(plain.filmId) as any
        if (!f) return null
        return {
          shareId: plain.shareId as string,
          tmdbId: Number(f.tmdbId),
          seasonNumber: Number(f.seasonNumber) || 0,
          title: f.title as string,
          originalTitle: (f.originalTitle ?? null) as string | null,
          genres: (f.genres ?? null) as string[] | null,
          originCountries: (f.originCountries ?? null) as string[] | null,
          posterPath: (f.posterPath ?? null) as string | null,
          year: (f.year ?? null) as number | null,
          voteAverage: (f.voteAverage ?? null) as number | null,
          mediaType: String(f.mediaType || 'movie'),
          source: (f.source ?? null) as string | null,
          contentTypeSource: (f.contentTypeSource ?? null) as string | null
        }
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
  }

  /**
   * 作品总数（快路径）：资源按其映射影片 tmdbId 分组（多作品资源计多组），无映射以资源 id 兜底。
   *
   * 2026-12-02 性能优化：旧实现先把 4.2 万条合规 share.id 拉进 Node，再分两批查 map/film 做 Set 去重，
   * 每次作品列表请求都要重复全量扫描（实测 0.4~0.56s）。改为两条 SQL 聚合：
   * ① COUNT(DISTINCT valid tmdbId)  ② 无有效映射的资源条数（每条以资源 id 兜底）。
   * 口径与旧 JS 版一致：film 软删/tmdbId<=0 视为无效映射，回退到资源 id。
   */
  async countWorkGroups(filters: { platform?: string; ids?: string[] }): Promise<number> {
    const where = await this.buildPublicScopeWhere({
      ...(filters.platform ? { platform: filters.platform } : {}),
      ...(filters.ids && filters.ids.length > 0 ? { id: { [Op.in]: filters.ids } } : {})
    })
    // 复用 Sequelize 的 where 生成器，避免手写 SQL 条件与公开口径闸门漂移；
    // 生成的条件已对字面量转义，不再额外绑定 replacements。
    const queryGenerator = (this.model.sequelize as any).getQueryInterface().queryGenerator
    const scopeSql = queryGenerator.getWhereConditions(where, 'share', this.model, {}) as string
    const validMapJoin = `
      JOIN share_film_map m ON m.shareId = \`share\`.\`id\`
      JOIN share_film f ON f.id = m.\`filmId\` AND f.\`deletedAt\` IS NULL AND f.\`tmdbId\` > 0`
    const [mapped, fallback] = await Promise.all([
      (this.model.sequelize as any).query(
        `SELECT COUNT(DISTINCT f.\`tmdbId\`) AS c
           FROM share AS \`share\` ${validMapJoin}
          WHERE ${scopeSql} AND \`share\`.\`deletedAt\` IS NULL`,
        { type: QueryTypes.SELECT }
      ) as Array<{ c: string | number }>,
      (this.model.sequelize as any).query(
        `SELECT COUNT(*) AS c
           FROM share AS \`share\`
          WHERE ${scopeSql} AND \`share\`.\`deletedAt\` IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM share_film_map m
              JOIN share_film f ON f.id = m.\`filmId\` AND f.\`deletedAt\` IS NULL AND f.\`tmdbId\` > 0
              WHERE m.\`shareId\` = \`share\`.\`id\`)`,
        { type: QueryTypes.SELECT }
      ) as Array<{ c: string | number }>
    ])
    return Number(mapped?.[0]?.c ?? 0) + Number(fallback?.[0]?.c ?? 0)
  }

  /** 作品头元数据（三级模型口径）：该 tmdbId 的影片行（含季 0 整剧行），季升序 */
  async findWorkFilms(tmdbId: number) {
    const rows = await ShareFilm.findAll({
      where: { tmdbId: Math.floor(tmdbId), deletedAt: null as any },
      order: [['seasonNumber', 'ASC']],
      attributes: ['tmdbId', 'seasonNumber', 'title', 'posterPath', 'year', 'voteAverage', 'overview', 'genres', 'originCountries', 'releaseDate', 'extraMeta', 'mediaType']
    })
    return rows.map((r) => r.get({ plain: true })) as Array<{ tmdbId: number; seasonNumber: number; title: string; posterPath: string | null; year: number | null; voteAverage: number | null; overview?: string | null; genres?: string[] | null; originCountries?: string[] | null; releaseDate?: string | null; extraMeta?: Record<string, unknown> | null; mediaType?: string | null }>
  }

  /** P5-8.6：admin 详情页 + C 端「包含作品」区数据 — map × film 两段 schema 查询（季行携带各自简介/年份/评分；M2 补 extraMeta 供非影视纯文本行取 sizeHint）
   * 0922：补 itemPaths（evidence.paths 原样）——C 端内容清单按文件树条目展示时，用它把条目与影片对应（主绑定边 evidence 为 null，返回 []） */
  async findShareWorks(shareId: string): Promise<Array<{
    tmdbId: number
    mediaType: string
    seasonNumber: number
    title: string
    posterPath: string | null
    overview: string | null
    year: number | null
    voteAverage: number | null
    isPrimary: boolean
    extraMeta: Record<string, unknown> | null
    itemPaths: string[]
  }>> {
    const maps = await ShareFilmMap.findAll({
      where: { shareId },
      attributes: ['filmId', 'isPrimary', 'evidence']
    })
    if (!maps.length) return []
    const films = await ShareFilm.findAll({
      where: { id: { [Op.in]: maps.map((m) => m.get({ plain: true }).filmId as string) } },
      attributes: ['id', 'tmdbId', 'mediaType', 'seasonNumber', 'title', 'posterPath', 'overview', 'year', 'voteAverage', 'extraMeta']
    })
    const mapByFilm = new Map(maps.map((m) => {
      const p = m.get({ plain: true }) as any
      const evidence = (p.evidence ?? null) as { paths?: unknown } | null
      const paths = Array.isArray(evidence?.paths)
        ? (evidence!.paths as unknown[]).filter((x): x is string => typeof x === 'string')
        : []
      return [p.filmId as string, { isPrimary: Boolean(p.isPrimary), paths }]
    }))
    return films
      .map((f) => {
        const p = f.get({ plain: true }) as any
        const edge = mapByFilm.get(p.id as string)
        return {
          tmdbId: Number(p.tmdbId),
          mediaType: p.mediaType as string,
          seasonNumber: Number(p.seasonNumber) || 0,
          title: p.title as string,
          posterPath: (p.posterPath ?? null) as string | null,
          overview: (p.overview ?? null) as string | null,
          year: (p.year ?? null) as number | null,
          voteAverage: (p.voteAverage ?? null) as number | null,
          extraMeta: (p.extraMeta ?? null) as Record<string, unknown> | null,
          isPrimary: edge?.isPrimary ?? false,
          itemPaths: edge?.paths ?? []
        }
      })
      .sort((a, b) => (b.isPrimary ? 1 : 0) - (a.isPrimary ? 1 : 0) || a.tmdbId - b.tmdbId || a.seasonNumber - b.seasonNumber)
  }

  /** 作品季覆盖（三级模型口径）：一批资源对该 tmdbId 的逐资源季覆盖（film.seasonNumber，≥1 才算季） */
  async findWorkSeasonCoverage(tmdbId: number, shareIds: string[]) {
    if (shareIds.length === 0) return [] as Array<{ shareId: string; seasonNumber: number }>
    const films = await ShareFilm.findAll({
      where: { tmdbId: Math.floor(tmdbId), deletedAt: null as any },
      attributes: ['id', 'seasonNumber']
    })
    if (!films.length) return []
    const seasonByFilm = new Map(films.map((f) => {
      const p = f.get({ plain: true }) as any
      return [p.id as string, Number(p.seasonNumber) || 0]
    }))
    const maps = await ShareFilmMap.findAll({
      where: { filmId: { [Op.in]: films.map((f) => f.get({ plain: true }).id as string) }, shareId: { [Op.in]: shareIds } },
      attributes: ['shareId', 'filmId']
    })
    return maps
      .map((m) => {
        const p = m.get({ plain: true }) as any
        return { shareId: p.shareId as string, seasonNumber: seasonByFilm.get(p.filmId) ?? 0 }
      })
      .filter((r) => r.seasonNumber >= 1)
  }

  /**
   * 作品版本行（三级模型口径）：两段 ORM——film 行（同 tmdbId 各季）→ map 边 shareIds → IN 查询。
   * （.docs/09-16/资源影片作品三级模型需求.md §8 P2，行为与 JSON 口径对齐，D2 季维度折叠）。
   * P5-8.8：legacy 灰度逃生口下线，本方法是 workVersions 唯一路径。
   */
  async findWorkVersionRowsViaMap(tmdbId: number) {
    const idNum = Math.floor(tmdbId)
    const films = await ShareFilm.findAll({ where: { tmdbId: idNum }, attributes: ['id'], paranoid: false })
    if (!films.length) return []
    const maps = await ShareFilmMap.findAll({ where: { filmId: films.map((f) => f.id) }, attributes: ['shareId'] })
    const shareIds = [...new Set(maps.map((m) => m.shareId))]
    if (!shareIds.length) return []
    return this.model.findAll({
      where: {
        ...(await this.buildPublicScopeWhere()),
        id: { [Op.in]: shareIds }
      },
      order: [['viewCount', 'DESC'], ['id', 'ASC']],
      attributes: this.workVersionProjectionViaMap()
    } as any)
  }

  /** workVersions 投影（三级模型口径）：头元数据/季覆盖来自 film 行，不再携带两个 JSON 投影 */
  private workVersionProjectionViaMap() {
    return {
      include: [
        [Sequelize.fn('JSON_EXTRACT', Sequelize.col('fileTree'), Sequelize.literal("'$.fileCount'")), 'fileCountPath'],
        // 0922 T2.1：版本卡（ResourceCard）常显大小
        [Sequelize.fn('JSON_EXTRACT', Sequelize.col('fileTree'), Sequelize.literal("'$.totalSize'")), 'totalSizePath']
      ],
      exclude: ['fileTree', 'url', 'urlHash', 'linkCheckReason', 'searchQuery', 'taskId', 'manualMatch', 'tmdbMeta', 'aiReviewResult']
    }
  }

  /** stale 文件树批刷目标：活链 + probedAt 早于 before（可选平台过滤），旧树优先 */

  /** stale 文件树批刷目标：活链 + probedAt 早于 before（可选平台过滤），旧树优先 */
  findStaleTreeRows(before: string, platform?: string, limit = 500) {
    return this.model.findAll({
      where: {
        // 0925 加 UNCHECKED：excel 导入行 linkStatus 恒 0 但有树（建树与链检独立管道），
        // 旧口径只捞 VALID 漏掉这批有树但未检测的资源
        linkStatus: { [Op.in]: [LINK_STATUS.VALID, LINK_STATUS.UNCHECKED] },
        ...(platform ? { platform: platform.toUpperCase() } : {}),
        // Sequelize JSON 路径查询：probedAt < before（before 为 ISO 字符串，字典序=时间序）。
        // 比较已隐含 fileTree 非 NULL（SQL NULL 行 JSON 路径比较不命中），无需再判 fileTree IS NOT NULL
        'fileTree.probedAt': { [Op.lt]: before }
      },
      order: [['fileTree.probedAt', 'ASC']],
      limit
    } as any)
  }

  /**
   * noFid 文件树批刷目标（2026-10-06 夸克在线播放配套）：活链 + 有树但树内无 fid 的夸克资源。
   * fid 是在线播放定位文件的门牌号（quarkProber 2026-10-05 起写入）；此前爬的存量树都没有，
   * 重爬一遍即补齐。口径仅 QUARK——其他平台探测器不写 fid，树内恒无 fid 不排除会无限重探。
   * 2026-12-14：fileTree NOT LIKE 对 616MB JSON 全表扫描 8.42s，改为读 hasFid 虚拟生成列 +
   * (platform, hasFid, linkStatus, deletedAt) 索引；生成列表达式与旧 NOT LIKE 完全同义，
   * fileTree 为 SQL NULL 时记为 1（非缺口），避免把无树行混进 noFid 队列。
   * hasFid 是 VIRTUAL 列，不落行存，索引存计算值；查询可走 Using index。
   */
  findNoFidRows(platform = 'QUARK', limit = 1000) {
    // 整个 where 用单个 literal：此前 [Op.and]: [literal(...)] 的文件树条件在组合 where 里
    // 被整体吞掉（2026-10-06 实测抓现行——SQL 里无 fileTree 条件，队列在重爬已补过的资源）
    return this.model.findAll({
      where: literal(this.buildNoFidWhereSql(platform)),
      order: [['updatedAt', 'DESC']],
      limit
    } as any)
  }

  /** noFid 口径 SQL 片段（活链 + 有树但无 fid；platform 为内部常量非用户输入，无注入面） */
  private buildNoFidWhereSql(platform: string): string {
    return `platform = '${platform.toUpperCase()}' AND linkStatus IN (1, 0) AND deletedAt IS NULL AND hasFid = 0`
  }

  /** noFid 队列余量计数（TreeRefreshJob 优先级判定用；与 findNoFidRows 共用 literal 口径） */
  async countNoFidRows(platform = 'QUARK'): Promise<number> {
    const count = await this.model.count({ where: literal(this.buildNoFidWhereSql(platform)) } as any)
    // count + literal(where) 时 Sequelize 返回 GroupedCountResultItem[]（按 literal 分组），取首行 n
    if (Array.isArray(count)) return Number((count[0] as any)?.n ?? 0)
    return Number(count)
  }

  /**
   * TMDB 批量收录库存过滤行（TmdbIngestService.filterByInventory 数据源）。
   * 【原生 SQL 豁免登记】AGENTS §17.19 白名单：依赖 tmdbMeta JSON 路径操作符（->>'$.source' 等）
   * + LOWER(REPLACE(title)) 归一化 + 双大 IN 列表 OR 组合，ORM where 需多层 fn/literal 拼接，
   * 可读性与等价性均劣于本 SQL；入参全部走 replacements 绑定，无注入面。
   * 返回 {title, metaId}（metaId = tmdbMeta.tmdbId JSON 投影）。
   */
  async findTmdbInventoryRows(names: string[], ids: string[], mediaType: string): Promise<Array<{ title: string | null; metaId: string | null }>> {
    // QueryTypes.SELECT 下 sequelize.query 直接返回行数组（非默认模式的 [rows, metadata] 元组），
    // 不可 [rows] 解构——2026-11-19 下沉时误用解构，rows 变成首行对象，
    // TmdbIngestService.filterByInventory 的 for (const r of rows) 抛「rows is not iterable」，
    // 生产 TMDB 片单收录自 11-19 起连续失败。
    const rows = await this.model.sequelize!.query(
      `SELECT title, tmdbMeta->>'$.tmdbId' AS metaId
         FROM share
        WHERE deletedAt IS NULL
          AND (LOWER(REPLACE(title, ' ', '')) IN (:names)
               OR (tmdbMeta IS NOT NULL
                   AND (tmdbMeta->>'$.source' IS NULL OR tmdbMeta->>'$.source' IN ('', 'tmdb'))
                   AND (tmdbMeta->>'$.mediaType' = :mediaType OR tmdbMeta->>'$.mediaType' IS NULL)
                   AND tmdbMeta->>'$.tmdbId' IN (:ids)))`,
      { replacements: { names, ids: ids.length ? ids : ['__none__'], mediaType }, type: QueryTypes.SELECT }
    ) as Array<{ title: string | null; metaId: string | null }>
    return rows ?? []
  }

  /** noTree 队列 where（findNoTreeRows 与 countNoTreeRows 共用，口径演进只改这里） */
  private buildNoTreeWhere(platform?: string): Record<string, any> {
    return {
      // 0925 运营债修复：加入 UNCHECKED——excel 导入行 linkStatus 恒 0，
      // 旧口径只捞 VALID 使 2.5 万导入资源永不建树、首页卡片永久锁外
      linkStatus: { [Op.in]: [LINK_STATUS.VALID, LINK_STATUS.UNCHECKED] },
      // 2026-09-29 平台白名单：115/天翼/123盘等分享列表 API 需登录态，只走 htmlFallback
      // 文案判活（tree 恒 null），结构上建不了树——不排除则 1.27 万条永无树资源在队列里
      // 反复白探（占队头 71%）。调用方显式指定 platform 时以其为准（单平台重扫场景）。
      platform: { [Op.in]: platform ? [platform.toUpperCase()] : [...TREE_CAPABLE_PLATFORMS] },
      [Op.or]: [
        { fileTree: { [Op.is]: null } },
        // 哨兵过期（noTreeProbedAt 早于 30 天）：两侧都收敛成字符串比较——
        // 坑：JSON_EXTRACT 返回的 JSON 字符串与 DATETIME 直接比较会走数值转换
        // （"2026-..." → 2026，DATETIME → 20260830120000），2026 < 20260830 恒成立，
        // 30 天门槛形同虚设、哨兵行被立即重捞（2026-09-29 本地 worker 实测踩中）。
        // DATE_FORMAT 出同格式 ISO 字符串后字典序即时间序。
        literal("(JSON_EXTRACT(fileTree, '$.noTreeProbedAt') IS NOT NULL AND JSON_UNQUOTE(JSON_EXTRACT(fileTree, '$.noTreeProbedAt')) < DATE_FORMAT(DATE_SUB(NOW(), INTERVAL 30 DAY), '%Y-%m-%dT%H:%i:%sZ'))")
      ]
    }
  }

  /**
   * noTree 文件树批刷目标：活链 + 从未建树（item 化补树用）。
   * 2026-09-29 死队列修复：原口径「fileTree 整列 NULL 或 tree=JSON null」+ createdAt 升序，
   * 探测过但拿不到树的行（unchanged 分支不写任何标记）永远占住队头被反复重探——
   * 生产实测每批 500 条更新率仅 0~14%，队列半年不前进（无树 1.77 万条全部纯 NULL 堆积）。
   * 新口径：从未探测（fileTree 纯 NULL）+ 探测过无树但哨兵过期（noTreeProbedAt 早于 30 天，
   * 周期性重试一次以覆盖资源复活场景）。哨兵由 ShareFileTreeService 的 unchanged 分支写入。
   */
  findNoTreeRows(platform?: string, limit = 1000) {
    return this.model.findAll({
      where: this.buildNoTreeWhere(platform),
      order: [['createdAt', 'ASC']],
      limit
    } as any)
  }

  /** noTree 队列余量计数（TreeRefreshJob 严格优先级判定用：noTree>0 时跳过 stale） */
  async countNoTreeRows(platform?: string): Promise<number> {
    return (await this.model.count({ where: this.buildNoTreeWhere(platform) } as any)) as unknown as number
  }

  /**
   * 刮削队列（2026-10-10 metaEnrich）：活链 + 已建树（hasTree 生成列）+ 从未刮削（unmatched）。
   * 失效链不烧外部接口预算；hasTree 用 2026-10-04 生成列真列（免 fileTree JSON 全列解析），
   * 该列模型未声明（STORED 不参与 ORM 写入），where 必须 literal 引用（见迁移档案注释）；
   * createdAt 升序 = 先到先刮，与建树队列（建完即入本队列）天然流水线衔接。
   *
   * 2026-12-09 查无超期重扫（默认开启，META_ENRICH_RETRY_NOTFOUND=0 可关）：
   * 历史 notFound 是终态、错误永远洗不掉，所以超期后重新入队。但**不能和新资源抢队列**——
   * 生产 9698 条超期，若按 createdAt 混排，新爬到的资源会被压到几天后。故分两段取：
   * 先取 unmatched 填满 limit，剩余名额再给超期 notFound，且每轮最多 RETRY_BATCH 条
   * （2 小时一轮 ≈ 每天 1200 条，约 8 天清一遍；配额紧张时关开关即可，不改代码）。
   */
  async findUnmatchedWithTree(limit = 200) {
    const primary = (await this.model.findAll({
      where: { metaMatchStatus: 'unmatched', ...this.buildHasTreeLiveWhere() },
      order: [['createdAt', 'ASC']],
      limit
    } as any)) as any[]
    if (primary.length >= limit || !this.notFoundRetryEnabled()) return primary
    const retry = (await this.model.findAll({
      where: this.buildNotFoundRetryWhere(),
      order: [['createdAt', 'ASC']],
      limit: Math.min(limit - primary.length, RETRY_BATCH)
    } as any)) as any[]
    return [...primary, ...retry]
  }

  /** 刮削队列余量计数（MetaEnrichJob 空批次判定用）：新资源 + 可重扫的超期查无 */
  async countUnmatchedWithTree(): Promise<number> {
    const primary = (await this.model.count({
      where: { metaMatchStatus: 'unmatched', ...this.buildHasTreeLiveWhere() }
    } as any)) as unknown as number
    if (!this.notFoundRetryEnabled()) return primary
    const retry = (await this.model.count({ where: this.buildNotFoundRetryWhere() } as any)) as unknown as number
    return primary + retry
  }

  /** 超期查无重扫 where（阈值与健康度 notFoundStale 同源；ISO 时间串可字典序比较） */
  private buildNotFoundRetryWhere(): Record<string, any> {
    const staleIso = new Date(Date.now() - NOT_FOUND_RETRY_MS).toISOString()
    // 两个 literal 必须**合成一条**：分别塞进 [Op.and] 数组时 Sequelize 会给每个 literal
    // 外加一层括号，最终 WHERE 括号错位（实测 ER_PARSE_ERROR，near ") ORDER BY"）
    return {
      linkStatus: { [Op.in]: [LINK_STATUS.VALID, LINK_STATUS.UNCHECKED] },
      metaMatchStatus: 'not_found',
      // notFound 占位一律带 retrievedAt（实测 9801 条无一缺失）；缺失行不进重扫，避免误伤
      [Op.and]: [
        literal(
          "`share`.`hasTree` = 1 AND JSON_UNQUOTE(JSON_EXTRACT(`share`.`tmdbMeta`, '$.retrievedAt')) < '" +
            staleIso +
            "'"
        )
      ]
    }
  }

  /**
   * 查无超期重扫开关（2026-12-09 起默认开启）：超期 notFound 重新入队，靠时间洗掉错误结论。
   * 关掉用 META_ENRICH_RETRY_NOTFOUND=0（配额紧张时可临时关闭，不必改代码重发）。
   */
  private notFoundRetryEnabled(): boolean {
    return String(process.env.META_ENRICH_RETRY_NOTFOUND ?? '').trim() !== '0'
  }

  /** 刮削队列公共 where：hasTree 生成列 literal + 非失效链（不烧外部接口预算） */
  private buildHasTreeLiveWhere(): Record<string, any> {
    return {
      [Op.and]: [literal('`share`.`hasTree` = 1')],
      linkStatus: { [Op.in]: [LINK_STATUS.VALID, LINK_STATUS.UNCHECKED] }
    }
  }

  /**
   * 健康度缺口 where（collectHealthStats 计数与 findAbnormalPage 下钻共用，口径冻结一致）。
   * 「无树」直接读 hasTree STORED 生成列：生成列定义覆盖 fileTree 为 SQL NULL、`$.tree`
   * 为 JSON null，以及 `$.tree` 缺失（如仅含 noTreeProbedAt 的标记行）三种情况；旧 JSON
   * 双判会漏掉第三种（实测差 71 行），这里顺带修正口径。避免每次 count 全表解析大 JSON
   * （2026-12-14 实测 13.3s）。
   * notFoundStale 阈值 NOT_FOUND_RETRY_MS 与 TmdbMetaService 重查策略同源，锚点用应用侧时钟
   */
  private buildGapWhere(type: 'tmdbMissing' | 'notFoundStale' | 'liveNoTree' | 'noFid'): Record<string, any> {
    if (type === 'noFid') return literal(this.buildNoFidWhereSql('QUARK'))
    switch (type) {
      case 'tmdbMissing':
        return {
          sourceType: SHARE_SOURCE_TYPE.CRAWL,
          tmdbMeta: null,
          manualMatch: { [Op.or]: [false, null] }
        }
      case 'notFoundStale':
        return {
          sourceType: SHARE_SOURCE_TYPE.CRAWL,
          'tmdbMeta.notFound': true,
          'tmdbMeta.retrievedAt': { [Op.lt]: new Date(Date.now() - NOT_FOUND_RETRY_MS).toISOString() }
        }
      case 'liveNoTree':
        return {
          linkStatus: LINK_STATUS.VALID,
          [Op.and]: [literal('`share`.`hasTree` = 0')]
        }
    }
  }

  /**
   * R6 搜索建议行：标题匹配，热度优先。2026-11-19 闸门变异步读取。
   * 2026-12-03：长词走 ngram FULLTEXT（suggest 防抖高频，避免每字符一次全表扫），
   * 单字符降级 LIKE（ngram token_size=2 无法成词）。语义与管理端列表搜索一致。
   */
  async findSuggestRows(keyword: string, limit = 10) {
    const cond = buildKeywordCondition(keyword)
    // 关键词条件整体作为一个 Op.and 项交给 publicScope：buildPublicScopeWhereSync 只拆 Op.and、
    // 不拆 Op.or，若把单字符降级的 Op.or 摊平到 extra 顶层，会覆盖 hasTree 门槛的 Op.or，
    // 导致 suggest 返回无树资源（2026-12-03 审查确认 bug）。整体包裹后：
    // 长词 → AND(MATCH)，单字符 → AND(LIKE OR LIKE)，与门槛形成顶层 AND，OR 语义不退化。
    const extra: Record<string | symbol, unknown> =
      cond[Op.and] || cond[Op.or] ? { [Op.and]: cond } : {}
    return this.model.findAll({
      where: await this.buildPublicScopeWhere(extra),
      order: [['viewCount', 'DESC'], ['id', 'ASC']],
      limit
    })
  }


  /** R1 换源候选：失效 + 有 tmdbId（脏标题/冷却在 Service 过滤） */
  findResupplyCandidates(limit = 200) {
    return this.model.findAll({
      where: {
        linkStatus: 2,
        sourceType: SHARE_SOURCE_TYPE.CRAWL,
        // Sequelize JSON 路径查询（嵌套对象写法，生成 json_unquote(json_extract(...)) != 'null'）
        tmdbMeta: { tmdbId: { [Op.ne]: null } }
      },
      order: [['linkCheckedAt', 'DESC']],
      limit
    })
  }

  /** R2 追更候选：活链剧集 + 有 tmdbId + 仅 TMDB 来源（轮询排序在 Service）。
   *  source 判定含 SQL NULL 语义（历史数据缺省视为 tmdb），JSON 路径 is null 对 SQL NULL 行
   *  会生成 `IS 'null'` 而漏行，ORM 无等价表达——以局部 literal 收敛在本仓储层兜底 */
  findTvFollowCandidates(limit = 300) {
    return this.model.findAll({
      where: {
        linkStatus: 1,
        sourceType: SHARE_SOURCE_TYPE.CRAWL,
        // Sequelize JSON 路径查询：tmdbMeta->'$.mediaType' = 'tv'
        tmdbMeta: { mediaType: 'tv', tmdbId: { [Op.ne]: null } },
        [Op.and]: [
          literal(`(JSON_EXTRACT(tmdbMeta, '$.source') IS NULL OR JSON_EXTRACT(tmdbMeta, '$.source') = 'tmdb')`)
        ]
      },
      order: [['updatedAt', 'DESC']],
      limit
    })
  }

  /** 按 ID 集合查未软删行（管理端多选批量富化用） */
  async findWhereIn(ids: string[]): Promise<Share[]> {
    return this.model.findAll({ where: { id: ids, deletedAt: null } as any })
  }

  /** C 端落地页统计：上架总数 / 覆盖平台数 / 已匹配影视条目数（paranoid 自动滤软删） */
  async stats(): Promise<{ totalShares: number; platformCount: number; movieCount: number }> {
    const where = { status: SHARE_STATUS.ONLINE }
    const [totalShares, platformCount, movieCount] = await Promise.all([
      this.model.count({ where } as any),
      this.model.count({ where, distinct: true, col: 'platform' } as any),
      this.model.count({ where: { ...where, tmdbMeta: { [Op.not]: null } } } as any)
    ])
    return {
      totalShares: Number(totalShares),
      platformCount: Number(platformCount),
      movieCount: Number(movieCount)
    }
  }

  /**
   * 平台分组统计（公开口径，2026-09-19）：作品广场「全部平台」筛选项动态化——
   * 只返回库中实际有资源的平台及数量（写死全平台会出现选中即空结果的死选项）。
   * 口径与作品/资源列表一致：crawl + 上架 + 有文件树（buildPublicScopeWhere）。
   */
  /**
   * 管理端平台分组（0925 用户需求：管理列表平台筛选动态化）：全量口径——
   * 不限状态/来源/树（管理列表能筛到下架与无树行），软删行仍排除（paranoid 默认）
   */
  async countPlatformGroupsAdmin(): Promise<Array<{ platform: string; count: number }>> {
    const rows = await this.model.findAll({
      attributes: ['platform', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      group: ['platform'],
      order: [[Sequelize.literal('COUNT(`platform`)'), 'DESC']],
      raw: true
    } as any)
    return (rows as any[]).map((r) => ({ platform: String(r.platform), count: Number(r.count) }))
  }

  async countPlatformGroups(): Promise<Array<{ platform: string; count: number }>> {
    const rows = await this.model.findAll({
      where: await this.buildPublicScopeWhere(),
      attributes: ['platform', [Sequelize.fn('COUNT', Sequelize.col('id')), 'count']],
      group: ['platform'],
      order: [[Sequelize.literal('COUNT(`platform`)'), 'DESC']],
      raw: true
    } as any)
    return (rows as any[]).map((r) => ({ platform: String(r.platform), count: Number(r.count) }))
  }

  /** SEO sitemap 作品页清单：share_item groupKey 归一为影片 workKey（去季去重）；数千量级内存分组可接受 */
  /** SEO sitemap 作品清单：按不可变 workId 分组（2026-12-10），URL = /share/work/{workId} */
  async listSitemapWorks(): Promise<Array<{ workId: string; updatedAt: Date | null }>> {
    const ShareItemModel = (this.model.sequelize as any).models.ShareItem
    const rows = (await ShareItemModel.findAll({
      attributes: ['workId', [Sequelize.fn('MAX', Sequelize.col('updatedAt')), 'updatedAt']],
      where: { status: 0, workId: { [Op.ne]: null } },
      group: ['workId'],
      raw: true
    })) as Array<{ workId: string; updatedAt: Date | null }>
    const byWork = new Map<string, Date | null>()
    for (const r of rows) {
      const wid = String(r.workId || '')
      if (!wid) continue
      const prev = byWork.get(wid)
      const cur = r.updatedAt ? new Date(r.updatedAt) : null
      if (!prev || (cur && cur > prev)) byWork.set(wid, cur)
    }
    return [...byWork.entries()].map(([workId, updatedAt]) => ({ workId, updatedAt }))
  }

  /** SEO sitemap 资源清单：内容资源（crawl+import）+ 上架 + 非失效（死链不进 sitemap），热度优先 */
  async listSitemapShares(limit = 5000): Promise<Array<{ id: string; updatedAt: Date | null }>> {
    return this.model.findAll({
      attributes: ['id', 'updatedAt'],
      where: {
        sourceType: { [Op.in]: [...PUBLIC_SOURCE_TYPES] },
        status: SHARE_STATUS.ONLINE,
        linkStatus: { [Op.ne]: LINK_STATUS.INVALID }
      },
      order: [['viewCount', 'DESC']],
      limit,
      raw: true
    } as any)
  }

  /**
   * R11 健康度原始统计（ShareHealthService.collectMetrics 的数据访问部分，指标组装留在 Service）。
   * SUM(CASE WHEN…) 条件计数是 ORM 无抽象的聚合场景，fn/literal 收敛在本仓储层（合规逃生舱）；
   * paranoid 自动滤软删，替代原 5 条原生 SQL 手写的 deletedAt IS NULL。
   * 口径冻结：.docs/09-10/攒点工具需求开发文档.md §3.1
   */
  async collectHealthStats(): Promise<ShareHealthRawStats> {
    // 2026-12-14：hasTree 为 STORED 生成列，直接读列即可；原 fileTree JSON 表达式在
    // 3.8 万行上做逐行 json_extract，实测 13.3s，并会把 buffer pool 里的热点页挤出去。
    const HAS_TREE_COND = '`share`.`hasTree` = 1'

    const [byPlatformRows, statusRows, sourceRows, extractCount, tmdbMissing, notFoundStale, liveNoTree] =
      await Promise.all([
        this.model.findAll({
          attributes: [
            'platform',
            [Sequelize.fn('COUNT', Sequelize.col('*')), 'total'],
            [Sequelize.fn('SUM', Sequelize.literal('CASE WHEN linkStatus = 1 THEN 1 ELSE 0 END')), 'valid'],
            [Sequelize.fn('SUM', Sequelize.literal(`CASE WHEN ${HAS_TREE_COND} THEN 1 ELSE 0 END`)), 'hasTree'],
            [Sequelize.fn('SUM', Sequelize.literal('CASE WHEN tmdbMeta IS NOT NULL THEN 1 ELSE 0 END')), 'hasMeta']
          ],
          group: ['platform'],
          order: [[Sequelize.literal('total'), 'DESC']],
          raw: true
        } as any),
        this.model.findAll({
          attributes: ['linkStatus', [Sequelize.fn('COUNT', Sequelize.col('*')), 'c']],
          group: ['linkStatus'],
          raw: true
        } as any),
        this.model.findAll({
          attributes: ['sourceType', [Sequelize.fn('COUNT', Sequelize.col('*')), 'c']],
          group: ['sourceType'],
          raw: true
        } as any),
        // extractCode != '' 对 NULL 行不命中（三值逻辑），等价原 SQL 的 IS NOT NULL AND != ''
        this.model.count({ where: { extractCode: { [Op.ne]: '' } } } as any),
        this.model.count({ where: this.buildGapWhere('tmdbMissing') } as any),
        this.model.count({ where: this.buildGapWhere('notFoundStale') } as any),
        this.model.count({ where: this.buildGapWhere('liveNoTree') } as any)
      ])

    return {
      byPlatformRows: (byPlatformRows as any[]).map(r => ({
        platform: String(r.platform),
        total: Number(r.total),
        valid: Number(r.valid),
        hasTree: Number(r.hasTree),
        hasMeta: Number(r.hasMeta)
      })),
      statusRows: (statusRows as any[]).map(r => ({ linkStatus: Number(r.linkStatus), c: Number(r.c) })),
      sourceRows: (sourceRows as any[]).map(r => ({ sourceType: String(r.sourceType), c: Number(r.c) })),
      extractCount: Number(extractCount),
      tmdbMissing: Number(tmdbMissing),
      notFoundStale: Number(notFoundStale),
      liveNoTree: Number(liveNoTree)
    }
  }

  /**
   * R11 异常资源分页（健康度缺口下钻，口径与 ShareHealthService.collectMetrics 冻结一致）。
   * abnormalType: invalid=失效 / error=检测异常 / unchecked=未检测 / liveNoTree=活链无树 /
   * tmdbMissing=TMDB缺失 / notFoundStale=notFound超期
   */
  findAbnormalPage(
    abnormalType: string,
    page: { current: number; size: number },
    extra: { platform?: string; keyword?: string } = {}
  ) {
    const andConditions: any[] = []
    if (extra.platform) andConditions.push({ platform: extra.platform })
    if (extra.keyword) andConditions.push({ title: { [Op.like]: `%${extra.keyword}%` } })

    switch (abnormalType) {
      case 'invalid':
        andConditions.push({ linkStatus: 2 })
        break
      case 'error':
        andConditions.push({ linkStatus: 3 })
        break
      case 'unchecked':
        andConditions.push({ linkStatus: 0 })
        break
      case 'liveNoTree':
        andConditions.push(this.buildGapWhere('liveNoTree'))
        break
      case 'tmdbMissing':
        andConditions.push(this.buildGapWhere('tmdbMissing'))
        break
      case 'notFoundStale':
        andConditions.push(this.buildGapWhere('notFoundStale'))
        break
      case 'noFid':
        andConditions.push(this.buildGapWhere('noFid'))
        break
      default:
        throw new Error(`未知异常类型: ${abnormalType}`)
    }

    const where = andConditions.length === 1 ? andConditions[0] : { [Op.and]: andConditions }
    return this.model.findAndCountAll({
      where,
      order: [['updatedAt', 'DESC']],
      offset: (page.current - 1) * page.size,
      limit: page.size
    })
  }
}
