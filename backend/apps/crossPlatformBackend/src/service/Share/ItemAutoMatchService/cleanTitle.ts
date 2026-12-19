/**
 * 脏标题清洗（2026-10-04，纯函数）
 *
 * 来源：notFound 条目标题清洗重匹配（.temp/title-clean-rematch，58%→66% 命中率迭代产物）。
 * 针对实测脏模式——扩展名尾巴/方圆括号技术段/技术参数词/音轨字幕词/季前缀季词/
 * 波浪与丨类插入干扰符/CJK 间嵌拉丁字母（前缀截断策略）/胶连 1080P 技术串/年份剥离。
 * 输出：{ main: 主查询词, english: 备选英文段, year: 年份线索 }——main 优先 CJK，英文段兜底。
 */

/** 括号段（先整体剥，空标题时回退括号内） */
const BRACKET_RE = /[【\[（(]([^】\]）)]{0,60})[】\]）)]/g

/** 技术参数词（词边界，全大小写） */
const TECH_TOKENS = [
  '2160p', '1080p', '1080i', '720p', '480p', '4k', '8k', 'uhd', 'bd', 'blu-?ray', 'bluray', 'web-?dl',
  'web-?rip', 'hdtv', 'dvdrip', 'remux', 'hevc', 'x26[45]', 'h\\.26[45]', 'avc', 'x264', 'ac3', 'aac',
  'flac', 'dts', 'dd[257]\\.?[01]?', 'hdr', 'dv', '10bit', '8bit', '60fps', 'dc', 'uncut', 'extended',
  'remastered', 'ma', 'novel', '国语', '中字', '中英双字', '简繁', '繁体', '简体', '双语', '音轨',
  '字幕', '官中', '国语中字', '高清', '无水印', '无台标', '全集', '全\\d+集', '完结', '臻彩',
  '国英', '粤英', '日英', 'crf\\d+', 'proper', 'repack', 'limited', 'imax', '3d',
  // 2026-12-07 补强：中文 HDR/视界标记（实测「钢琴家 HDR 杜比视界」残留"杜比视界"→ TMDB 0 命中）
  '杜比视界', '杜比全景声', '杜比', '臻彩视界', '原盘', '杜比音效'
]
const TECH_RE = new RegExp(`(^|[\\s._\\-])(${TECH_TOKENS.join('|')})([\\s._\\-]|$)`, 'gi')

/** 站点/组名水印 */
const SITE_RE = /[\w]*www\.[\w.]+|[\w]*66Ys\.Co|\[\w+-\w+\]|-{2,}.*$/g

/**
 * 季/集 token 清洗（单一真源，2026-12-07 补强）
 *
 * 三条正则原内联在 cleanTitle 第 5 步循环里；2026-12-07 实测发现 cleanSearchQuery
 * 未复用导致「看不见的城市 ... 第1季」清洗后仍带季词 → TMDB 0 命中。抽出共享，
 * cleanTitle 与 cleanSearchQuery 同调，杜绝第二实现（AGENTS.md §15）。
 * 语义不变：纯季词标题 / 季集区间（第1-5季）/ 独立末尾季词（第1季、S01、全3季）。
 */
export function stripSeasonTokens(t: string): string {
  return t
    .replace(/^第[一二三四五六七八九十\d]+\s*季$|^S\d{1,2}$/i, ' ')
    .replace(/(?<![0-9A-Za-z])(?:S\d{1,2}|第?[一二三四五六七八九十\d]+)\s*[-–~～]\s*(?:S?\d{1,2}|第?[一二三四五六七八九十\d]+)?\s*(?:季|部|集)?(?:\s|$)/g, ' ')
    .replace(/(?:^|\s)(?:S\d{1,2}|第[一二三四五六七八九十\d]+季|全\d+季)(?=\s|$)/g, ' ')
}

/** 富化查询词额外技术词（平台/音轨标记，TECH_TOKENS 未覆盖；2026-12-07 未识别治理） */
const EXTRA_TECH_RE = /(?:^|[\s._\-])(?:atvp|ddp\s*5\s*[01]?|h\s*[26]\d{2})(?=[\s._\-]|$)/gi

/**
 * 发布组水印 + 音轨标记（2026-12-08 带噪声池真源核验：整串送 TMDB 必空）
 *
 * - 音轨：`2Audio` / `5Audios` / `N Audios`
 * - 发布组-FRDS：`mUHD-FRDS` / `MNHD-FRDS` 等任意 `[A-Za-z0-9]{2,}-FRDS`（整体剥，不留残片）
 * - GREENOTEA：发布组名
 *
 * 只用于 cleanSearchQuery（富化查询词），不动 TECH_TOKENS（被 cleanTitle 共用，影响面大）。
 * 安全证据：matched 1200 条回放剥空 0、中文主体被剥坏 0，详见 .docs/12-08/清洗词表水印补强方案.md。
 */
const RELEASE_GROUP_RE = /(?:^|[\s._\-])(?:\d+\s*audios?|[A-Za-z0-9]{2,}[-_.]?frds|greentea|greenotea)(?=[\s._\-]|$)/gi

/** 尾部单连字符站点水印（-AilMWeb / 0-CSWEB / -ZmWeb 等） */
const TAIL_SITE_RE = /(?:^|\s)\d*\s*[-–]\s*[A-Za-z][A-Za-z0-9]{2,}(?=\s|$)/g

/** HTML 实体解码（&#39; / &amp; 等；网盘标题常见数据库转义残留） */
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_m, n) => {
      const cp = Number(n)
      return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : ' '
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, n) => {
      const cp = parseInt(n, 16)
      return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : ' '
    })
    .replace(/&(?:amp|quot|lt|gt|nbsp|apos);/gi, ' ')
}

/**
 * 富化搜索查询词强清洗（2026-12-07 作品未识别根因治理）
 *
 * 与 cleanTitle 的分工：cleanTitle 把中英拆成 main/english（供 autoMatch 多查询词验收），
 * 本函数**保留中英双语主体、只剥噪声**——专门喂给 TMDB 富化搜索。
 * 解决"钢琴家 HDR""冲锋车 Two Thumbs Up 2015 -AilMWeb"整串送 TMDB 必空的缺口。
 * 单一真源：技术词复用 TECH_RE，不在本函数复制词表。
 */
export function cleanSearchQuery(raw: string): string {
  let t = decodeEntities(String(raw ?? ''))
  // 拉丁重音 NFD→ASCII：cleanName 的白名单 [^\p{Script=Han}A-Za-z0-9] 会把 í/é 切碎成空格
  // （「Cidade Invisível」→「cidade invis vel」→ TMDB 0 命中）；归一化后原名仍可命中。
  t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  t = t.replace(/\.(mp4|mkv|avi|rmvb|ts|wmv|flv|torrent|lnk|m2ts|iso)$/i, '')
  t = t.replace(TAIL_SITE_RE, ' ')
  t = t.replace(EXTRA_TECH_RE, ' ')
  t = t.replace(RELEASE_GROUP_RE, ' ') // 2026-12-08 发布组水印/音轨标记（带噪声池 0% 命中根因）
  let prev = ''
  while (prev !== t) {
    prev = t
    t = t.replace(TECH_RE, ' ').replace(SITE_RE, ' ')
    t = stripSeasonTokens(t) // 2026-12-07 补强：与 cleanTitle 共用季词真源，消除「第1季」残留
    t = t.replace(/\s+/g, ' ').trim()
  }
  t = t.replace(/(?:^|\s)(?:19|20)\d{2}(?=\s|$)/g, ' ')
  return t.replace(/\s+/g, ' ').trim()
}

export interface MatchQuery {
  /** 主查询词：剥离序号/括号噪声/演员尾巴/胶连年份后的片名 */
  query: string
  /** 剥离单字母前缀后的兜底变体；无前缀或剥离后过短时为 null */
  prefixVariant: string | null
}

/**
 * 匹配查询词净化（2026-12-19 最近收录影视未命中治理）
 *
 * 生产样本标题常见源站防爬形态：`M冒牌暴徒2026`、`10.剧名（61集）演员＆演员2026`。
 * cleanSearchQuery 只剥技术词/季词/站点水印，序号、括号集数、尾部演员串和胶连年份仍会留在查询词里；
 * 本函数在不改变既有 cleanTitle 主/英文拆分口径的前提下，补一层匹配专用噪声剥离。
 *
 * 单字母前缀不做全局删除（避免误伤 `A计划` 这类合法片名），而是同时返回原词与剥前缀变体，
 * 由调用方作为搜索候选依次尝试。
 */
export function normalizeMatchQuery(raw: string): MatchQuery {
  let t = cleanSearchQuery(raw)
  // 排序序号前缀：10. / 10、 / 10:
  t = t.replace(/^\d{1,3}[.、:：\-–]\s*/, '')
  // 括号噪声：集数标记、演员标注、平台/版本段
  t = t.replace(/[【\[（(][^】\]）)]{0,80}[】\]）)]/g, ' ')
  // 胶连年份尾巴（年份未与主体留空格时，cleanSearchQuery 的空格年份正则剥不到）
  t = t.replace(/(?:19|20)\d{2}\s*$/, '')
  // 尾部演员串：标题后接「演员＆演员」或「演员 演员」，整段剥除
  t = t.replace(/^(.{2,30}?)\s+[\u4e00-\u9fff·]{2,4}(?:\s*[&＆]\s*[\u4e00-\u9fff·]{2,4})+\s*$/, '$1')
  t = t.replace(/[._·｜|]+/g, ' ').replace(/\s+/g, ' ').trim()

  const prefix = t.match(/^([A-Za-z])(?=[\u4e00-\u9fff])/)?.[1] ?? null
  const prefixVariant = prefix
    ? t.slice(1).replace(/^[\s·:：\-_]+/, '').trim()
    : null
  return {
    query: t,
    prefixVariant: prefixVariant && prefixVariant.length >= 2 ? prefixVariant : null
  }
}

export interface CleanResult {
  main: string
  english: string
  year: number | null
}

export function cleanTitle(raw: string): CleanResult {
  let t = String(raw ?? '')

  // 1. 扩展名
  t = t.replace(/\.(mp4|mkv|avi|rmvb|ts|wmv|flv|torrent|lnk|m2ts|iso)$/i, '')

  // 2. 年份线索（首个 19xx/20xx）
  const yearMatch = t.match(/(?:^|[^\d])((19|20)\d{2})(?:[^\d]|$)/)
  const year = yearMatch ? Number(yearMatch[1]) : null

  // 3. 括号段：剥外层【】[]（）()，保留括号内疑似片名作回退
  const bracketContents: string[] = []
  t = t.replace(BRACKET_RE, (_m, inner: string) => {
    bracketContents.push(String(inner))
    return ' '
  })

  // 4. 分隔符统一（含 # & 干扰分隔）+ 单字母破折前缀（"S-死神TV"/"X-香蜜"）
  t = t.replace(/[._·｜|#&]+/g, ' ').replace(/[\s]+/g, ' ').trim()
  t = t.replace(/^[A-Z][-–]\s*/, '')

  // 5. 技术参数词/站点水印/季词/集数区间（循环到不动点）
  let prev = ''
  while (prev !== t) {
    prev = t
    t = t.replace(TECH_RE, ' ').replace(SITE_RE, ' ')
    // 季/集 token（单一真源 stripSeasonTokens；含区间/纯季词/末尾季词三条正则）
    t = stripSeasonTokens(t)
    t = t.replace(/(?:^|\s)(?: END|END| end)$/i, ' ')
    t = t.replace(/\s+/g, ' ').trim()
  }

  // 6. 干扰符：波浪/竖线（插入型干扰直接删）
  t = t.replace(/[~～丨｜]/g, '')
  // 6.5 集数/季数区间：N-M季、第N-M集、N-M部 → 剥数字区间保留单位（疑犯追踪1-5季→疑犯追踪季）
  t = t.replace(/\d+[-–~～]\d+(?=季|集|部|话|話)/g, '')
  t = t.replace(/第\d+[-–~～]\d+(?=集|季|部|话|話)/g, '')

  // 7. CJK 间嵌孤立拉丁字母：前缀截断（实习医生G蕾→实习医生；替换型干扰无法还原原字）
  const inter = t.match(/^([\u4e00-\u9fff：:，,·\s]{2,})[a-zA-Z](?=[\u4e00-\u9fff])/)
  if (inter && inter[1].replace(/[\s：:，,·]/g, '').length >= 2) {
    t = inter[1].trim()
  }

  // 8. 主词/英文段拆分（英文段剥季数/版本/评分标记）
  let main = t
  let english = ''
  const engSeg = t.match(/((?:[A-Za-z][A-Za-z'’&.:!-]{2,}\s+){1,}[A-Za-z][A-Za-z'’&.:!-]{2,})/)
  if (engSeg) {
    english = engSeg[1]
      .replace(/\bS\d{1,2}(?:-?E?\d{0,2})?\b/gi, ' ')
      .replace(/\bEP\s*\d+\b/gi, ' ')
      .replace(/\bV\d{1,2}\b/gi, ' ')
      .replace(/\b(?:19|20)\d{2}\s*[-–]\s*(?:19|20)\d{2}\b/g, ' ')
      .replace(/\s+/g, ' ').trim()
    const rest = t.replace(engSeg[1], ' ').replace(/\s+/g, ' ').trim()
    if (rest.length >= 2) main = rest
  }

  // 8.5 胶连技术串（BD1080P 等）与年份 token 剥离（保留在 year 字段）
  main = main.replace(/(?:BD|UHD|WEB|HDTV|BLU)?(?:2160|1080|720)[pPiI](?:[.\-]?(?:X26[45]|HEVC|AC3|DDP?5?[01]?))*/gi, ' ')
  main = main.replace(/(?<=[^\d])[48]K(?=\s|$)/gi, ' ')
  main = main.replace(/^(?:19|20)\d{2}[\s\-–—]+/, ' ')
  main = main.replace(/(?:^|\s)(?:19|20)\d{2}(?=\s|$)/g, ' ')
  main = main.replace(/\s+/g, ' ').trim()

  // 9. main 残留零散拉丁/数字尾巴；含 CJK 主体时剥离孤立小数字（评分/集数残留）
  main = main.replace(/\s+\d{1,2}\s*$/, '').replace(/^[a-zA-Z]\s+/, '').trim()
  if (/[\u4e00-\u9fff]/.test(main)) {
    main = main.replace(/(?:^|\s)\d(?:\s+\d){1,}(?=\s|$)/g, ' ')
    main = main.replace(/\s\d\.\d(?=\s|$)/g, ' ')
    main = main.replace(/\s+\d{1,2}(?=\s|$)/g, ' ')
  }
  main = main.replace(/\s+/g, ' ').trim()

  // 10. 括号回退：主体空时用首个含 CJK 的括号内容再洗一轮
  if (main.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '').length < 2) {
    for (const inner of bracketContents) {
      const re = cleanTitle(inner)
      if (re.main.length >= 2) return { ...re, year: re.year ?? year }
    }
  }

  return { main: main.trim(), english: english.trim(), year }
}
