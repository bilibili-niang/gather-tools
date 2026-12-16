/**
 * 多源演职员适配（2026-12-10，B 方案：各平台用各自原生字段补）
 *
 * 背景：TMDB 对中文/日系 ACG 的演职员收录很弱（OV A、国漫、中文真人剧经常只有基础信息），
 * 而 Bangumi / AniList 的**原生结构化接口**恰好有这些（persons / characters+声优 / staff），
 * 所以演职员不走「跨源查 TMDB」，而是各源自己解析，统一落成 TmdbCredits 结构，
 * 前端一套展示逻辑不变。
 *
 * 本文件只放纯函数（岗位映射、时长文本解析、人名拆分），零 IO，便于单测。
 */
import type { TmdbCreditCast, TmdbCreditCrew, TmdbCredits } from '@/schema/share/Share'

/** 岗位内部 token（前端按 job 匹配关键职员行、按 department 分组） */
export const JOB = {
  DIRECTOR: 'Director',
  SCREENPLAY: 'Screenplay',
  STORY: 'Story',
  PRODUCER: 'Producer',
  MUSIC: 'Original Music Composer',
  CHARACTER_DESIGN: 'Character Design',
  ANIMATION: 'Animation',
  CINEMATOGRAPHY: 'Director of Photography',
  EDITOR: 'Editor'
} as const

/** Bangumi 岗位（中文 relation）→ 内部 token + 部门 */
const BANGUMI_JOB_MAP: Record<string, { job: string; department: string }> = {
  导演: { job: JOB.DIRECTOR, department: 'Directing' },
  監督: { job: JOB.DIRECTOR, department: 'Directing' },
  监督: { job: JOB.DIRECTOR, department: 'Directing' },
  总导演: { job: JOB.DIRECTOR, department: 'Directing' },
  脚本: { job: JOB.SCREENPLAY, department: 'Writing' },
  编剧: { job: JOB.SCREENPLAY, department: 'Writing' },
  系列构成: { job: JOB.SCREENPLAY, department: 'Writing' },
  剧本: { job: JOB.SCREENPLAY, department: 'Writing' },
  原作: { job: JOB.STORY, department: 'Writing' },
  原案: { job: JOB.STORY, department: 'Writing' },
  音乐: { job: JOB.MUSIC, department: 'Sound' },
  人物设定: { job: JOB.CHARACTER_DESIGN, department: 'Art' },
  角色设计: { job: JOB.CHARACTER_DESIGN, department: 'Art' },
  制片人: { job: JOB.PRODUCER, department: 'Production' },
  出品人: { job: JOB.PRODUCER, department: 'Production' },
  分镜: { job: 'Storyboard', department: 'Writing' },
  演出: { job: 'Episode Director', department: 'Directing' },
  美术监督: { job: 'Art Direction', department: 'Art' },
  摄影监督: { job: 'Director of Photography', department: 'Camera' },
  音响监督: { job: 'Sound Director', department: 'Sound' },
  色彩设计: { job: 'Color Design', department: 'Art' },
  摄影: { job: JOB.CINEMATOGRAPHY, department: 'Camera' },
  剪辑: { job: JOB.EDITOR, department: 'Editing' }
}

/** AniList staff role（英文）→ 内部 token + 部门 */
const ANILIST_JOB_MAP: Record<string, { job: string; department: string }> = {
  Director: { job: JOB.DIRECTOR, department: 'Directing' },
  'Assistant Director': { job: JOB.DIRECTOR, department: 'Directing' },
  'Original Creator': { job: JOB.STORY, department: 'Writing' },
  'Original Story': { job: JOB.STORY, department: 'Writing' },
  Script: { job: JOB.SCREENPLAY, department: 'Writing' },
  Screenplay: { job: JOB.SCREENPLAY, department: 'Writing' },
  'Series Composition': { job: JOB.SCREENPLAY, department: 'Writing' },
  Music: { job: JOB.MUSIC, department: 'Sound' },
  'Character Design': { job: JOB.CHARACTER_DESIGN, department: 'Art' },
  'Animation Director': { job: JOB.ANIMATION, department: 'Animation' },
  Producer: { job: JOB.PRODUCER, department: 'Production' }
}

/**
 * 公司类 relation（动画制作/发行…不是自然人，塞进职员表会出现「动画制作：京都动画」这种错位）。
 * 这些不落 crew，制作公司属于作品归属信息，不走演职员表。
 */
const COMPANY_RELATIONS = new Set(['动画制作', '制作', '发行', '制作公司', '动画公司', '出品公司'])

export function isCompanyRelation(raw: string): boolean {
  return COMPANY_RELATIONS.has(String(raw ?? '').trim())
}

/** 岗位/部门归一（未知岗位原样保留，department 兜底 Crew） */
export function mapJob(source: 'bangumi' | 'anilist', raw: string): { job: string; department: string } {
  const key = String(raw ?? '').trim()
  const table = source === 'bangumi' ? BANGUMI_JOB_MAP : ANILIST_JOB_MAP
  return table[key] ?? { job: key, department: 'Crew' }
}

/**
 * 时长文本 → 分钟（Bangumi infobox 形如「24分钟」「1小时30分钟」「115分钟」「12分」）。
 * 解析不出正数返回 null——宁可不展示，也不写错数字。
 */
export function parseRuntimeText(raw: unknown): number | null {
  const text = String(raw ?? '').trim()
  if (!text) return null
  const hour = /(\d+(?:\.\d+)?)\s*(?:小时|時間|時間|h|H)/.exec(text)
  const minute = /(\d+(?:\.\d+)?)\s*(?:分钟|分|min|m)/.exec(text.replace(/(\d+(?:\.\d+)?)\s*(?:小时|h|H)/i, ''))
  let total = 0
  if (hour) total += Number(hour[1]) * 60
  if (minute) total += Number(minute[1])
  if (!total) {
    // 「2:05」这类「时:分」写法
    const colon = /^(\d{1,2}):(\d{2})$/.exec(text)
    if (colon) total = Number(colon[1]) * 60 + Number(colon[2])
  }
  return total > 0 ? Math.round(total) : null
}

/** 人名/语言/地区多值文本拆分：兼容 、 / , / ・ / 空白分隔，去空去重 */
export function splitMultiValue(raw: unknown): string[] {
  const text = String(raw ?? '').trim()
  if (!text) return []
  const parts = text.split(/[、,，/／・|]/).map((s) => s.trim()).filter(Boolean)
  return [...new Set(parts)]
}

/** 拼装 TmdbCredits；两组都空返回 null（避免空对象落库） */
export function buildCredits(cast: TmdbCreditCast[], crew: TmdbCreditCrew[]): TmdbCredits | null {
  if (!cast.length && !crew.length) return null
  return { cast: cast.slice(0, 40), crew: crew.slice(0, 30) }
}
