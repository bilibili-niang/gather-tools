/**
 * 文件树结构信号（2026-12-07 P2，方案 §P2）
 *
 * 背景：treeKind 只有 game/video/unknown，无法区分「有声书章节」与「多片名合集」。
 * 本模块基于全树统计产出结构信号，供 LLM prompt 摘要、works 归约前置判定共用。
 * 纯函数、零 IO；复用 CodeReview/works 的 analyzeTree，不重写扩展名/集数口径。
 */
import type { FileTreeNode } from '@/schema/share/Share'
import { analyzeTree } from '@/service/Share/CodeReview/works'

export interface TreeShapeSignals {
  /** 音频占音频+视频的比例（0~1；无音视频为 0） */
  audioRatio: number
  /** 带序号/章节标记的音频文件数 */
  audioChapters: number
  /** 去掉集号/画质噪声后的不同视频片名数（合集判定用） */
  distinctVideoNames: number
  /** 顶层含媒体文件的单元数 */
  topMediaUnits: number
  /** 检出集号的文件数 */
  episodeFiles: number
  /** 音频章节为主、无有效视频：不应走 TMDB 影视匹配 */
  nonFilm: boolean
  /** 多部不同片名：合集本身合法，保留逐部拆分 */
  collection: boolean
}

const VIDEO_EXT = /\.(?:mp4|mkv|avi|rmvb|rm|wmv|mpg|mpeg|flv|mov|m2ts|ts|webm|vob|iso)$/i
const AUDIO_EXT = /\.(?:wma|mp3|m4a|flac|aac|wav|ape|ogg)$/i
const MEDIA_EXT = /\.(?:mp4|mkv|avi|rmvb|rm|wmv|mpg|mpeg|flv|mov|m2ts|ts|webm|vob|iso|wma|mp3|m4a|flac|aac|wav|ape|ogg|pdf|epub|mobi|exe|dmg|msi|apk)$/i
const EPISODE_MARK = /(?:^|[\s._-])(?:s\d{1,2}e\d{1,3}|e\d{1,3}|第\s*\d+\s*[集话期]|\d{1,4})(?:$|[\s._-])/i
const CHAPTER_MARK = /(?:第\s*\d+\s*[章节回集]|\d{1,4}\s*[：:.]|[（(]\s*\d{1,4}\s*[)）])/

/** 视频文件名 → 去集号/技术词的片名主干（只用于计数不同片名，不用于建条目） */
function videoTitleOf(name: string): string {
  return String(name ?? '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/s\d{1,2}e\d{1,3}/gi, ' ')
    .replace(/第\s*\d+\s*[集话期部]/gi, ' ')
    .replace(/\b(?:4k|hdr|2160p|1080p|720p|x265|remux|bluray|webrip|web-dl|ddp?\d*|aac)\b/gi, ' ')
    .replace(/\d{1,4}/g, ' ')
    .replace(/[._\-【】\[\]（）()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** 全树结构信号；无树返回全 0/false */
export function detectTreeShapeSignals(tree: FileTreeNode | null | undefined): TreeShapeSignals {
  const stats = analyzeTree(tree ?? null)
  const out: TreeShapeSignals = {
    audioRatio: 0,
    audioChapters: 0,
    distinctVideoNames: 0,
    topMediaUnits: 0,
    episodeFiles: 0,
    nonFilm: false,
    collection: false
  }
  if (!tree) return out

  const videoNames = new Set<string>()
  const walk = (n: FileTreeNode) => {
    if (n.type === 'file') {
      const name = String(n.name ?? '')
      if (VIDEO_EXT.test(name)) {
        const title = videoTitleOf(name)
        if (title) videoNames.add(title)
        if (EPISODE_MARK.test(name)) out.episodeFiles++
      } else if (AUDIO_EXT.test(name) && CHAPTER_MARK.test(name)) {
        out.audioChapters++
      }
      return
    }
    for (const c of n.children ?? []) walk(c)
  }
  walk(tree)

  const mediaTotal = stats.video + stats.audio
  out.audioRatio = mediaTotal > 0 ? stats.audio / mediaTotal : 0
  out.distinctVideoNames = videoNames.size
  out.topMediaUnits = (tree.children ?? []).filter((c) => {
    let has = false
    const scan = (n: FileTreeNode) => {
      if (n.type === 'file') {
        if (MEDIA_EXT.test(String(n.name ?? ''))) has = true
        return
      }
      for (const child of n.children ?? []) scan(child)
    }
    scan(c)
    return has
  }).length
  // 有声书判定要同时满足：无视频、音频≥5、音频近乎全占、且多为章节命名
  out.nonFilm = stats.video === 0 && stats.audio >= 5 && out.audioRatio >= 0.9 && out.audioChapters >= 3
  // 合集判定只看不同片名，不因集数多而误判（连续编号会被 videoTitleOf 归一）
  out.collection = out.distinctVideoNames >= 5
  return out
}

/** 供 prompt 摘要的一行结构信号 */
export function formatTreeShapeSignals(s: TreeShapeSignals): string {
  return [
    `结构信号：音频占比 ${(s.audioRatio * 100).toFixed(0)}% / 音频章节 ${s.audioChapters} / 不同片名 ${s.distinctVideoNames} / 顶层媒体单元 ${s.topMediaUnits} / 集号文件 ${s.episodeFiles}`,
    `非影视(有声书/章节音频)=${s.nonFilm ? '是' : '否'}；多片名合集=${s.collection ? '是' : '否'}`
  ].join('\n')
}
