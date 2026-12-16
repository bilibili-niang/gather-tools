/**
 * 展示标题统一产出（2026-12-04）——三端（Web 搜索页/详情页 + 小程序）共用一个口径。
 *
 * 背景：短剧（TMDB 无收录）在搜索页裸显 share.title 原始标题（"54.天亮之前屋里有人（59集）..."），
 * 用户看到的"乱码"来自展示层，不是识别层。share_item.title 的残缺串（D斗L 等）全部 status=0 隐藏，
 * 不进用户视线，故展示标题不采信条目名，避免 A计划/IT狂人 这类合法短名被误判为残缺。
 *
 * 优先级：tmdbMeta 正式名（刮削命中） > 保守清洗 share.title。
 * 保守清洗只去噪声（序号/集数/演员/画质/年份），保留剧名主体，绝不前缀截断。
 * 纯函数、零依赖，供 service 层与 DTO 拼装调用，避免 service↔service 循环。
 */

import { deinterfereTitle } from '@/service/Share/CodeReview/works'

/**
 * 展示层去干扰字母（2026-12-04）：网盘资源把防爬大写字母插进剧名（M没R人H会T听D到N你...）。
 * 识别侧 deinterfereTitle 只剥「两汉字之间」的字母，开头单字母留给 shareTitle 参照判定；
 * 展示层没有参照，这里用「同串 ≥2 个插入字母」作为污染特征，确认污染后才连开头一起剥，
 * 单字母开头（A计划 / L伦敦呼叫）无法纯规则区分合法片名，保守保留。
 */
function stripDisplayInterference(title: string): string {
  if (!title) return title
  // 统计插入字母：两汉字之间的单字母（识别侧已确认安全的规则）
  const infix = (title.match(/(?<=[\p{Script=Han}])[A-Za-z](?=[\p{Script=Han}])/gu) ?? []).length
  if (infix >= 2) {
    // ≥2 个插入字母 = 防爬污染特征（实习医生G蕾/哆啦A梦 仅 1 个字母，是合法片名，保留）
    // 确认污染后剥所有"紧贴汉字的孤立单字母"：汉字间 + 序号/冒号/空格后（34 F樊L楼 / X雪S山）
    // 边界：字母前后必须是非字母数字，连续字母块（HDR/DV/The）不碰
    const cleaned = deinterfereTitle(title)
    return cleaned
      .replace(/(?<![A-Za-z0-9])[A-Za-z](?=[\p{Script=Han}])/gu, '')
      .replace(/(?<=[\p{Script=Han}])[A-Za-z](?![A-Za-z0-9])/gu, '')
      .replace(/\s+/g, ' ')
      .trim() || cleaned
  }
  // 单字母开头不剥：A计划续集 / S上海环球 形式上一致，纯规则无法区分合法片名与防爬前缀，
  // 宁可保留单字母（人眼可读）也不误伤合法片名——这是"完全修复"的安全边界。
  return title
}

/**
 * 保守清洗：只去噪声、不截断语义。
 * 针对短剧命名 `54.天亮之前屋里有人（59集）韩琪&祭沅江&张靖涵&雅森2026`
 * → `天亮之前屋里有人`；`斗罗大陆2绝世唐门·动态漫(合集)` → `斗罗大陆2绝世唐门`。
 */
export function cleanDisplayTitle(raw: unknown): string {
  let t = String(raw ?? '').trim()
  if (!t) return ''

  // 1. 扩展名尾巴
  t = t.replace(/\.(mp4|mkv|avi|rmvb|ts|wmv|flv|torrent|lnk|m2ts|iso)$/i, '')
  // 2. 序号前缀（"54." / "03 " / "第54集 " 常见于短剧打包）
  t = t.replace(/^\d{1,3}\s*[.、\-–]\s*/, '')
  t = t.replace(/^第\s*\d{1,3}\s*[集话]\s*/, '')
  // 3. 括号段整体剥离（集数/完整版/画质/短剧营销词都在括号里）
  t = t.replace(/[【\[（(][^】\]）)]{0,80}[】\]）)]/g, ' ')
  // 4. 集数标记（"（59集）"已被上一步剥，这里兜底无括号形态 "59集全" / "全80集"）
  t = t.replace(/全?\s*\d{1,3}\s*集(?:全|完结)?/g, ' ')
  // 5. 画质技术串（保守：整词匹配，不碰剧名）
  t = t.replace(/\b(?:2160p|1080p|1080i|720p|480p|4k|8k|uhd|bluray|web-?dl|web-?rip|hdtv|dvdrip|remux|hevc|x26[45]|h\.26[45]|10bit|imax|3d)\b/gi, ' ')
  // 6. 尾部年份先剥（"蓝博＆谭盐盐2026" → "蓝博＆谭盐盐"），让演员串规则看到干净尾部
  t = t.replace(/\s*(?:19|20)\d{2}\s*$/, '')
  // 7. 演员串：&/＆ 分隔的 2-4 字中文人名段，且在标题尾部——
  //    ≥1 个 & 即可（2 位演员也常见），要求 & 两侧均为 2-4 字 CJK，避免误伤含 & 的剧名
  t = t.replace(/[\s&＆]+[\u4e00-\u9fff]{2,4}(?:[&＆][\u4e00-\u9fff]{2,4})+(?:\s|$)/g, ' ')
  t = t.replace(/(?:^|\s)[\u4e00-\u9fff]{2,4}(?:[&＆][\u4e00-\u9fff]{2,4})+(?:\s|$)/g, ' ')
  // 8. 形态后缀词（短剧/动态漫作为独立词出现在结尾时剥离，不切断剧名主体）
  t = t.replace(/\s*(?:AI\s*)?(?:擦边)?短剧\s*$/gi, '')
  t = t.replace(/\s*动态漫\s*$/gi, '')
  // 9. 分隔符与空白归一（不删字符，仅换成空格）
  t = t.replace(/[·・｜|]/g, ' ').replace(/[~～]/g, '').replace(/\s+/g, ' ').trim()

  // 10. 防爬插入字母：确认多字母污染后剥除（单字母开头保留，保护 A计划 等合法片名）
  t = stripDisplayInterference(t)

  return t || String(raw ?? '').trim()
}

export interface DisplayTitleInput {
  /** 资源原始标题（share.title）——保守清洗的数据源 */
  shareTitle: unknown
  /** 刮削正式名（tmdbMeta.title）——通常最高优先级 */
  tmdbTitle?: unknown
  /**
   * tmdbMeta.tmdbId（2026-12-08 占位 meta 绕过清洗 bug）：
   * 富化失败写入的占位 meta 是 `{ tmdbId: 0, notFound: true, title: 原始标题 }`，
   * 真命中 meta 的 tmdbId 是正整数。占位 meta 的 title 是原文脏标题，不能当正式名。
   * 二者任一判占位即降级 cleanDisplayTitle；缺省时保持旧行为（兼容只传 tmdbTitle 的调用方）。
   */
  tmdbId?: unknown
  /** tmdbMeta.notFound：true = 富化失败占位（标题即原始标题），禁止采信其 title */
  tmdbNotFound?: unknown
  /**
   * AI 审查结论（aiReviewResult）或其 match 值。
   * 关键：短剧常被爬虫错绑 tmdbMeta（短剧挂上"泰坦尼克号"），此时 match=mismatch，
   * 若仍信任 tmdbTitle 会把错名端上桌——必须降级用保守清洗的 share.title。
   * 未审查/不确定时仍信任 tmdb（多数正常影视资源走此路径）。
   */
  match?: unknown
  /** AI 审查结论整对象（列表投影 JSON_OBJECT 可能返回字符串，传它比传 match 值更稳） */
  aiReviewResult?: unknown
}

/** 从审查结论里取 match：兼容对象 / JSON_OBJECT 字符串 / 直接 match 值三种形态 */
function readMatch(input: DisplayTitleInput): string {
  const raw = input.aiReviewResult ?? input.match
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return String((raw as Record<string, unknown>).match ?? '')
  }
  if (typeof raw === 'string') {
    if (raw.trim().startsWith('{')) {
      try {
        return String((JSON.parse(raw) as Record<string, unknown>).match ?? '')
      } catch {
        return ''
      }
    }
    return raw
  }
  return ''
}

/** 统一展示标题：可用 tmdb 正式名 > 保守清洗原始标题 */
export function displayTitleOf(input: DisplayTitleInput): string {
  const tmdb = typeof input.tmdbTitle === 'string' ? input.tmdbTitle.trim() : ''
  // 占位 meta（富化失败）的 title 就是原始脏标题，采信它会绕过 cleanDisplayTitle——
  // 判据来自调用方传入的 tmdbMeta.tmdbId / .notFound（三端已同步）。
  const isPlaceholder =
    input.tmdbNotFound === true ||
    (input.tmdbId !== undefined && Number(input.tmdbId) <= 0)
  // mismatch = 文件树与 tmdbMeta 所指作品确定不一致，tmdb 标题是错绑，禁止采信
  if (tmdb && !isPlaceholder && readMatch(input) !== 'mismatch') return tmdb
  return cleanDisplayTitle(input.shareTitle)
}
