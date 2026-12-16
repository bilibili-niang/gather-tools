/**
 * 分类（genres）展示归一（2026-12-10 作品详情页需求）
 *
 * 背景：生产库 genres 是「多源混装」——TMDB 中文标准类目（动作/科幻/纪录…）占绝大多数，
 * 但 bangumi 源写入的是它的标签体系（电影/美剧/Netflix/漫画改/2024…），RAWG 是英文类目。
 * 直接原样渲染会出现「分类：Netflix、2024」这类噪音。
 *
 * 策略：数据不动（历史值保留，筛选口径不受影响），只在详情页读出时拆成两组：
 * - genres：能映射到 TMDB 标准中文类目的（英文原文一并翻译）
 * - genreTags：映射不上的其余标签（前端作次要标签展示，不冒充分类）
 * 游戏/书籍的分类语义与影视不同（RPG/Strategy、作者/出版社），不做归一，原样返回。
 */

/** TMDB 官方影视类目（中文）+ 常见英文原文 → 中文标准名 */
const GENRE_CANON: Record<string, string> = {
  // movie
  动作: '动作',
  冒险: '冒险',
  动画: '动画',
  喜剧: '喜剧',
  犯罪: '犯罪',
  纪录: '纪录',
  纪录片: '纪录',
  剧情: '剧情',
  家庭: '家庭',
  奇幻: '奇幻',
  历史: '历史',
  恐怖: '恐怖',
  音乐: '音乐',
  悬疑: '悬疑',
  爱情: '爱情',
  科幻: '科幻',
  电视电影: '电视电影',
  惊悚: '惊悚',
  战争: '战争',
  西部: '西部',
  // tv（TMDB tv 类目与 movie 不同名，合并展示时统一中文习惯）
  动作冒险: '动作冒险',
  儿童: '儿童',
  新闻: '新闻',
  真人秀: '真人秀',
  科幻奇幻: '科幻奇幻',
  肥皂剧: '肥皂剧',
  脱口秀: '脱口秀',
  战争政治: '战争政治',
  游戏节目: '游戏节目',
  // 英文原文（TMDB 未汉化 / RAWG / 其他源）
  Action: '动作',
  Adventure: '冒险',
  Animation: '动画',
  Comedy: '喜剧',
  Crime: '犯罪',
  Documentary: '纪录',
  Drama: '剧情',
  Family: '家庭',
  Fantasy: '奇幻',
  History: '历史',
  Horror: '恐怖',
  Music: '音乐',
  Mystery: '悬疑',
  Romance: '爱情',
  'Science Fiction': '科幻',
  'TV Movie': '电视电影',
  Thriller: '惊悚',
  War: '战争',
  Western: '西部',
  Kids: '儿童',
  News: '新闻',
  Reality: '真人秀',
  Soap: '肥皂剧',
  Talk: '脱口秀',
  'War & Politics': '战争政治',
  'Sci-Fi & Fantasy': '科幻奇幻',
  'Action & Adventure': '动作冒险',
  'Game Show': '游戏节目'
}

/** 纯噪声标签（平台名/年份/片源标记）——无展示价值，直接丢弃；改编方式（漫画改/小说改）等保留为次要标签 */
const NOISE_PATTERN = /^\d{4}$|netflix|hbo|bilibili|b站|爱奇艺|腾讯视频|优酷|^ova$|^oad$|^sp$/i

/** 影视/动漫类目才做归一（game/book 的分类是另一套语义） */
const FILM_LIKE_KINDS = new Set(['movie', 'tv', 'anime', 'film'])

export interface NormalizedGenres {
  /** 标准分类（已翻译中文，去重保序） */
  genres: string[]
  /** 非标准标签（bangumi 标签等；去重保序） */
  genreTags: string[]
}

/** 分类展示归一（纯函数，零依赖，可单测） */
export function normalizeGenresForDisplay(genres: unknown, kind: string | null | undefined): NormalizedGenres {
  const list = Array.isArray(genres) ? genres.map((g) => String(g ?? '').trim()).filter(Boolean) : []
  if (!FILM_LIKE_KINDS.has(String(kind ?? ''))) {
    return { genres: list, genreTags: [] }
  }
  const canon: string[] = []
  const tags: string[] = []
  for (const g of list) {
    const mapped = GENRE_CANON[g]
    if (mapped) {
      if (!canon.includes(mapped)) canon.push(mapped)
    } else if (!NOISE_PATTERN.test(g) && !tags.includes(g)) {
      tags.push(g)
    }
  }
  return { genres: canon, genreTags: tags }
}
