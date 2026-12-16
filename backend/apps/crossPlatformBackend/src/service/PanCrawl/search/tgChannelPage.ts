/**
 * TG 频道消息页解析（纯函数，无 ORM/网络依赖，单测直连）
 *
 * 2026-10-27 收敛为**唯一解析真源**（监听线 telegramChannel.job/工作流节点 与
 * 搜索线 tgChannelProvider 共用，此前双实现已行为漂移：监听线缺 href 回拼，
 * 锚文本形态网盘链接剥标签即丢——见 .docs/10-27/TG解析合并与平台注册表收敛方案.md §3.1）。
 *
 * 页面来源：t.me/s/<channel>（含 ?q= 搜索 / ?before= 翻页），经 CF 反代取回的 HTML。
 * 解析配方：data-post 分块 + 消息正文剥标签 + 锚文本 href 回拼。
 */
import type { SearchResult } from './types'
import { isValidPanShareUrl } from './panLinkExtractor'
import { detectPlatform } from '@/config/shareEnums'

export interface TgMessage {
  id: number
  text: string
}

const STRIP_RULES: Array<[RegExp, string]> = [
  [/<br\s*\/?>/gi, '\n'],
  [/<[^>]+>/g, ''],
  [/&nbsp;/g, ' '],
  [/&amp;/g, '&'],
  [/&lt;/g, '<'],
  [/&gt;/g, '>'],
  [/&quot;/g, '"'],
  [/&#39;/g, "'"]
]

/** 消息页 HTML → 消息列表（监听线/搜索线共用） */
export function parseChannelMessages(html: string, channel: string): TgMessage[] {
  const blocks = html.split(new RegExp(`data-post="${channel}/(\\d+)"`))
  const messages: TgMessage[] = []
  for (let i = 1; i < blocks.length; i += 2) {
    const id = Number(blocks[i])
    const chunk = blocks[i + 1] ?? ''
    const m = chunk.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/)
    if (!m || !Number.isFinite(id)) continue
    // 锚文本形态链接（<a href="网盘URL">夸克</a>）剥标签会丢 URL——剥标签前先抽取正文范围内的 href 拼回文本
    const rawText = m[1]
    const hrefs = [...rawText.matchAll(/href="(https?:\/\/[^"]+)"/g)].map((hm) => hm[1])
    let text = rawText
    for (const [pat, rep] of STRIP_RULES) text = text.replace(pat, rep)
    if (hrefs.length) text += `\n${hrefs.join('\n')}`
    text = text.trim()
    if (text) messages.push({ id, text })
  }
  return messages
}

// ==================== 资源名/标题门槛（监听 parseResource 与搜索 messageToSearchResult 共用） ====================

/** 非法资源名：纯日期（频道每日目录帖）或泛分类词——此类消息的链接属于目录列出的作品，
 * 挂在日期/泛词标题下入库即脏数据（2026-10-12 存量实证：日期标题 9 条全部 TMDB not_found） */
export const INVALID_NAME_RE = /^\d{4}年\d{1,2}月\d{1,2}日?$/
export const INVALID_NAME_WORDS = new Set(['电视剧', '电影', '动漫', '综艺', '短剧', '影视', '剧集', '资源', '合集'])

/** `名称[：:]` 行提取（监听 parseResource 与搜索 messageToSearchResult 共用正则） */
export function extractResourceName(text: string): string | null {
  return text.match(/名称[：:]\s*(.+?)(?:\n|$)/)?.[1]?.trim() ?? null
}

// ==================== 监听线结构化提取（自 TelegramChannelService 迁入，2026-10-27） ====================

export interface ParsedResource {
  name: string | null
  links: Array<{ platform: string; url: string }>
  code: string | null
}

/** 消息 → 结构化资源(名称 / 多平台链接 / 提取码) */
export function parseResource(text: string): ParsedResource | null {
  const name = extractResourceName(text)
  let links = [...text.matchAll(/(阿里|夸克|百度|迅雷|天翼|UC)[：:]?\s*(https?:\/\/\S+)/g)].map((mm) => ({
    platform: mm[1],
    url: mm[2],
  }))
  if (!links.length) {
    // 锚文本回退（2026-10-27 收敛修复）：href 回拼块中的 URL 与平台词被锚文本/提取码行隔开时，
    // 平台前缀正则打不中——按域名识别平台兜底（OTHER 域名不入列）。
    // platform 字段两种取值形态：前缀正则=原文平台词（夸克），回退=平台枚举值（QUARK）；
    // 下游 persistResource 不消费 platform（平台由 URL 重新识别），仅 url 参与入库。
    links = [...text.matchAll(/https?:\/\/\S+/g)]
      .map((mm) => ({ platform: detectPlatform(mm[0]), url: mm[0] }))
      .filter((l) => l.platform !== 'OTHER')
  }
  const code = text.match(/(?:提取码|密码|访问码)[：:]\s*([a-zA-Z0-9]{4})/)?.[1] ?? null
  if (!links.length) return null
  if (name && (INVALID_NAME_RE.test(name) || INVALID_NAME_WORDS.has(name))) return null
  return { name, links, code }
}

// ==================== 搜索线消息 → SearchResult ====================

/** 消息正文 → SearchResult：只保留带网盘分享链接的消息（目录帖/纯文案自然过滤） */
export function messageToSearchResult(msg: TgMessage, channel: string): SearchResult | null {
  // 判定用网盘 URL 白名单（锚文本形态无「平台前缀:」可依）；正式提链仍由 extractPanLinks 统一做
  const hasPanLink = [...msg.text.matchAll(/https?:\/\/\S+/g)].some((m) => isValidPanShareUrl(m[0]))
  if (!hasPanLink) return null
  const title = (extractResourceName(msg.text) || msg.text.split('\n')[0] || `${channel}#${msg.id}`).slice(0, 120)
  if (INVALID_NAME_RE.test(title) || INVALID_NAME_WORDS.has(title)) return null
  return {
    // 链接全部在 pageHtml 里由 extractPanLinks 提取（含 search_text 提码配对）；顶层 url 留空
    title,
    url: '',
    snippet: msg.text.slice(0, 200),
    pageHtml: msg.text
  }
}
