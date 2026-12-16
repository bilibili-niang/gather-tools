/**
 * 代码审查器 - 内容形态判定（纯函数）
 *
 * 来源：.docs/09-15/AI审查代码化与多作品展示需求.md §5.2
 * 判断依据优先级：文件扩展名与目录结构 > 目录命名 > 分享标题。
 * （2026-09-29 分类体系退役：原「站点分类 slug 映射/兜底」逻辑移除，
 *  分类维度由标签体系承担——爬虫默认打「网盘资源」标签，本模块只判 kind。）
 */
import type { TreeStats } from './works'

export interface KindVerdict {
  kind: string
  rules: string[]
}

/** kind → 命名关键词（压缩包/文档形态兜底链用） */
const KIND_NAME_HINTS: Record<string, string[]> = {
  movie: ['movie', 'film', '电影', '影视'],
  tv: ['tv', 'series', '剧集', '电视剧', '影视'],
  game: ['game', '游戏'],
  book: ['book', 'ebook', '书', '图书', '电子书'],
  software: ['software', 'soft', '软件'],
  course: ['course', '课程', '教程', '教育'],
  music: ['music', '音乐', '音频']
}

/**
 * 形态判定：扩展名统计优先，works 主形态次之，标题关键词兜底。
 */
export function judgeKind(input: {
  stats: TreeStats
  title: string
  rootName: string
  /** works 提取产物的主 kind（多数作品形态），缺省 null */
  dominantWorkKind?: string | null
}): KindVerdict {
  const { stats, title, rootName, dominantWorkKind } = input
  const rules: string[] = []

  // ---- kind：扩展名统计优先，works 主形态次之，标题关键词兜底 ----
  const blob = `${rootName} ${title}`
  let kind = 'other'
  if (stats.video > 0) {
    kind = stats.seasonMarked > 0 || stats.episodeMarked > 0 ? 'tv' : 'movie'
    rules.push(`kind:video-ext`)
  } else if (stats.audio > 0) {
    kind = 'music'
    rules.push('kind:audio-ext')
  } else if (stats.ebook > 0) {
    kind = 'book'
    rules.push('kind:ebook-ext')
  } else if (stats.software > 0) {
    kind = 'software'
    rules.push('kind:software-ext')
  } else if (stats.archive > 0 || stats.doc > 0) {
    for (const [k, hints] of Object.entries(KIND_NAME_HINTS)) {
      if (hints.some((w) => blob.toLowerCase().includes(w))) {
        kind = k
        rules.push('kind:name-keyword')
        break
      }
    }
  }
  // 游戏常以 exe 安装包形态分发：命名含游戏关键词时覆盖 software → game
  if (kind === 'software' && /游戏|game/i.test(blob)) {
    kind = 'game'
    rules.push('kind:game-name-override')
  }
  if (kind === 'movie' && stats.courseMarked > 0) {
    kind = 'course'
    rules.push('kind:course-marker')
  }
  if (kind === 'other' && dominantWorkKind && dominantWorkKind !== 'other') {
    kind = dominantWorkKind
    rules.push('kind:works-dominant')
  }
  return { kind, rules }
}
