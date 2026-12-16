import { literal, Op } from 'sequelize'
import { LINK_STATUS, PUBLIC_SOURCE_TYPES, TMDB_GENRE_WHITELIST } from '@/config/shareEnums'
import type { ShareSourceType } from '@/config/shareEnums'

/** ngram parser 的 token_size=2：单字符无法成词，必须降级 LIKE */
const NGRAM_MIN_LEN = 2

/**
 * ngram parser 无法为全角标点 / emoji 生成跨字符 token，短语匹配会在这些字符处断开而漏结果
 * （2026-12-03 本地 MySQL 8.4.5 实测：「三体·黑暗森林」LIKE 命中、MATCH 空集；
 * 英文标点空格/-/_/:/,/. 等正常）。这类关键词降级 LIKE 保证与优化前语义等价。
 * 覆盖：间隔号·、General Punctuation（…/引号/破折号）、CJK 标点、全角/半角形式、所有非 BMP（emoji）。
 */
const NGRAM_UNSAFE_CHAR_RE = /[\u00B7\u2000-\u206F\u3000-\u303F\uFF00-\uFFEF]|[\u{10000}-\u{10FFFF}]/u

/**
 * 搜索关键词的 SQL 条件字面量（2026-12-03 搜索性能优化）
 *
 * 长关键词走 ngram FULLTEXT 短语匹配（MATCH AGAINST '"kw"'）——生产实测 4~6s → 24~34ms，
 * 且短语模式与 LIKE '%kw%' 结果集逐字一致（42k 行 5 组关键词零差异）；
 * 单字符降级 LIKE（ngram 无法成词，直接 MATCH 会漏结果）。
 *
 * 安全：keyword 内的单引号 / 反斜杠转义（MySQL 字面量），双引号转义为空格
 * （短语包裹符，内部双引号会截断短语语义），再按 `'...'` 包成 SQL 字符串。
 */
export function buildKeywordMatch(kw: string): ReturnType<typeof literal> | null {
  const trimmed = kw.trim()
  if (!trimmed || [...trimmed].length < NGRAM_MIN_LEN) return null
  // 全角标点 / emoji 会让 ngram 短语 token 断裂导致漏结果，降级 LIKE（返回 null 由调用方走双分支）
  if (NGRAM_UNSAFE_CHAR_RE.test(trimmed)) return null
  // 短语内的双引号会提前闭合短语——替换为空格保持子串语义
  const escaped = trimmed.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, ' ')
  return literal(`MATCH(\`share\`.\`title\`, \`share\`.\`originalTitle\`) AGAINST ('"${escaped}"' IN BOOLEAN MODE)`)
}

/** 关键词条件：优先 FULLTEXT 短语匹配，短词/含特殊字符降级 LIKE（双分支保持原语义） */
export function buildKeywordCondition(kw: string): Record<string | symbol, unknown> {
  const trimmed = kw.trim()
  if (!trimmed) return {}
  const match = buildKeywordMatch(trimmed)
  if (match) return { [Op.and]: match }
  return {
    [Op.or]: [
      { title: { [Op.like]: `%${trimmed}%` } },
      { 'tmdbMeta.originalTitle': { [Op.like]: `%${trimmed}%` } }
    ]
  }
}

/** AI 审查状态白名单（CodeReview 状态机四态 + AiReviewService 流程态） */
export const AI_REVIEW_STATUS_VALUES = [
  'passed', 'unbound', 'suspicious', 'offline_illegal',
  'failed', 'content_blocked', 'deleted_invalid', 'no_tree'
] as const

/** 刮削匹配状态白名单（与 schema MetaMatchStatus 三态一致） */
export const META_MATCH_STATUS_VALUES = ['unmatched', 'matched', 'not_found'] as const

export type ShareListQuery = {
  keyword?: string
  platform?: string
  status?: number
  linkStatus?: number
  sourceType?: ShareSourceType
  /** 0929 进阶：删除状态筛选（deletedAt 维度）。true=仅软删行 / false=仅未删行 / 不传=不过滤。
   *  status=2 是软删落地前的死枚举（库里恒无 status=2 行），删除态一律走本字段 */
  deleted?: boolean
  /** 0922 T6.3：AI 审查状态筛选（管理端；'__none__' 表示未审查 NULL，其余走白名单） */
  aiReviewStatus?: string
  /** 2026-10-10：刮削匹配状态筛选（管理端表头过滤；白名单 = MetaMatchStatus 三态） */
  metaMatchStatus?: string
  /** 提取码派生状态筛选（管理端表头过滤；与前端 deriveCodeStatus 决策树同构） */
  codeStatus?: CodeStatus
  /** 是否有文件树筛选（管理端表头过滤；hasTree 为 STORED 生成列 0/1，见下方 codeStatus 段注释） */
  hasTree?: boolean
  /** R5 TMDB 类型筛选（白名单校验通过才生效） */
  genre?: string
  country?: string
  yearFrom?: number
  yearTo?: number
}

/** shareService.list 完整入参（筛选子集 ShareListQuery + 分页/排序/口径开关） */
export type ShareListParams = ShareListQuery & {
  current?: number
  size?: number
  sort?: string
  /** 管理端表头方向排序（优先于 sort） */
  ascs?: string
  descs?: string
  /** 标签 AND 筛选：资源需同时拥有全部给定标签 */
  tagIds?: string[]
  /** C 端公开口径：HAS_TREE 门槛 + 覆盖索引 hint */
  publicScope?: boolean
  /** 0929 管理列表可见软删行 */
  withDeleted?: boolean
}

/** 提取码派生态（判定顺序 = 前端 deriveCodeStatus：有码 → 免码 → 链接状态细分） */
export type CodeStatus = 'has_code' | 'free' | 'missing' | 'invalid' | 'unchecked'
const CODE_STATUS_VALUES: readonly string[] = ['has_code', 'free', 'missing', 'invalid', 'unchecked']

export function buildShareListWhere(query: ShareListQuery) {
  const where: Record<string | symbol, unknown> = {
    // status 仅在显式传入时过滤：C 端由 Controller 固定传 ONLINE，
    // 管理端不传则查全量（含已下架/已删除）——禁止在此加默认值，
    // 否则管理端列表丢失非上架记录（历史 bug：下架后从列表消失）
    // sourceType 不传时默认内容资源口径（crawl+import，excel 收录行管理端可见），显式传入则精确过滤
    sourceType: query.sourceType ?? { [Op.in]: [...PUBLIC_SOURCE_TYPES] }
  }

  if (query.status !== undefined) where.status = query.status
  // 0929 进阶：删除状态走 deletedAt 维度（与 status 筛选正交——软删行 status 保持删除前的值）
  if (query.deleted === true) where.deletedAt = { [Op.not]: null }
  else if (query.deleted === false) where.deletedAt = { [Op.is]: null }
  // 0922 T6.3：AI 识别状态（白名单 = CodeReview 状态机 + AiReviewService 流程态的并集）
  if (query.aiReviewStatus === '__none__') where.aiReviewStatus = { [Op.is]: null }
  else if (query.aiReviewStatus && (AI_REVIEW_STATUS_VALUES as readonly string[]).includes(query.aiReviewStatus)) {
    where.aiReviewStatus = query.aiReviewStatus
  }
  // 2026-10-10：刮削匹配状态（白名单 = metaMatchStatusOf 的三态派生口径）
  if (query.metaMatchStatus && (META_MATCH_STATUS_VALUES as readonly string[]).includes(query.metaMatchStatus)) {
    where.metaMatchStatus = query.metaMatchStatus
  }
  if (query.platform) where.platform = query.platform
  if (query.linkStatus !== undefined) where.linkStatus = query.linkStatus
  // 是否有文件树（生成列 0/1；与 codeStatus 的 literal 段共用同一生成列口径，互不冲突）
  if (query.hasTree === true) where.hasTree = 1
  else if (query.hasTree === false) where.hasTree = 0
  // R6：keyword 同时匹配中文标题与 TMDB 外文原名。
  // 2026-12-03 优化：长词走 ngram FULLTEXT 短语匹配（4~6s → ~30ms），短词降级 LIKE 保持语义。
  // 生成列 originalTitle 与 JSON 路径同源，故 MATCH 覆盖两列 = 原 OR 双分支语义。
  if (query.keyword?.trim()) {
    const cond = buildKeywordCondition(query.keyword)
    if (cond[Op.and]) where[Op.and] = [...((where[Op.and] as unknown[]) ?? []), cond[Op.and]]
    else if (cond[Op.or]) where[Op.or] = cond[Op.or]
  }

  // R5 TMDB 元数据筛选（JSON_EXTRACT 无索引全表扫——量级数百行可接受，过万需生成列，同 HAS_TREE 结论）
  // genre 走白名单：保证与前端下拉一致（genres 落库为 zh-CN 名称数组，LIKE 匹配数组整体文本）
  const genre = query.genre?.trim()
  if (genre && (TMDB_GENRE_WHITELIST as readonly string[]).includes(genre)) {
    where['tmdbMeta.genres'] = { [Op.like]: `%"${genre}"%` }
  }
  // 国家筛选：ISO 码两位大写白名单（正则校验防注入），LIKE 匹配 originCountry 数组整体文本
  const country = query.country?.trim().toUpperCase()
  if (country && /^[A-Z]{2}$/.test(country)) {
    where['tmdbMeta.originCountry'] = { [Op.like]: `%"${country}"%` }
  }
  // 年份为 Number 强转后的安全值；JSON 路径数值比较生成 CAST(json_unquote(...) AS DECIMAL)
  const yearFrom = Math.floor(Number(query.yearFrom))
  const yearTo = Math.floor(Number(query.yearTo))
  if ((Number.isFinite(yearFrom) && yearFrom > 1900) || (Number.isFinite(yearTo) && yearTo > 1900)) {
    const yearRange: Record<symbol, number> = {}
    if (Number.isFinite(yearFrom) && yearFrom > 1900) yearRange[Op.gte] = yearFrom
    if (Number.isFinite(yearTo) && yearTo > 1900) yearRange[Op.lte] = yearTo
    where['tmdbMeta.year'] = yearRange
  }

  // 提取码派生态：SQL 镜像前端 deriveCodeStatus 判定顺序（有码短路 → 有树=免码 → 按链接状态细分）。
  // 无码 = NULL 或空串。2026-10-04 生成列化：hasTree 为 STORED 生成列（写入时维护，
  // SQL NULL 与 JSON null 都算无树）——替代 fileTree JSON 全列解析 literal（~90MB/次全表地板）。
  // [] 空数组按有树算（生成列口径与前端 truthy 一致）。
  // 免码 = 有树无码（树可直接访问不需要提取码）；无树细分由链接状态决定（缺码/失效/待检测）
  if (query.codeStatus && CODE_STATUS_VALUES.includes(query.codeStatus)) {
    const noCode = { [Op.or]: [{ extractCode: { [Op.is]: null } }, { extractCode: '' }] }
    const hasTree = literal('`share`.`hasTree` = 1')
    const noTree = literal('`share`.`hasTree` = 0')
    const andBundle: unknown[] = []
    switch (query.codeStatus) {
      case 'has_code':
        andBundle.push({ extractCode: { [Op.ne]: null } }, { extractCode: { [Op.ne]: '' } })
        break
      case 'free':
        andBundle.push(noCode, hasTree)
        break
      case 'missing':
        andBundle.push(noCode, noTree, { linkStatus: LINK_STATUS.VALID })
        break
      case 'invalid':
        andBundle.push(noCode, noTree, { linkStatus: LINK_STATUS.INVALID })
        break
      case 'unchecked':
        andBundle.push(noCode, noTree, { linkStatus: { [Op.in]: [LINK_STATUS.UNCHECKED, LINK_STATUS.ERROR] } })
        break
    }
    // 2026-12-03：改为追加，避免覆盖 keyword 的 FULLTEXT MATCH 条件（二者正交需同时生效）
    where[Op.and] = [...((where[Op.and] as unknown[]) ?? []), ...andBundle]
  }

  return where
}
