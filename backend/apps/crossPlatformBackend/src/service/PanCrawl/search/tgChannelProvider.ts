import type { PanCrawlSearchProvider, SearchPage, SearchResult } from './types'
import { requestWithTimeout, DESKTOP_UA } from '@/utils/httpFetch'
import { buildSignedHeaders } from '@/service/Share/MetaProvider/proxySigner'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { parseChannelMessages, messageToSearchResult } from './tgChannelPage'
import { loadMirrorBase, validateMirrorBase } from './mirrorConfig'
import { detailOnlyLogger } from '../../../config/log4j'

export interface TgChannelProviderOptions {
  /** 反代基址；缺省读 cron_config `telegramChannelMirror`（与 telegramChannel.job 单一数据源），再缺省 https://t.me */
  mirrorBase?: string
  /** 频道名列表（不带 @） */
  channels?: string[]
  timeoutMs?: number
  /** 单频道返回消息上限（t.me/s ?q= 单页最多 20 条左右，超发无意义） */
  maxMessages?: number
  fetchImpl?: typeof fetch
}

const UA = DESKTOP_UA

/**
 * 失败响应体片段（P0-1 可观测性，方案 §1.3）：只取前 200 字符并压缩空白。
 * 严禁记录签名头/密钥——只取 body，且失败响应体来自 Worker/上游，不含本地密钥。
 */
async function readErrorSnippet(res: Response): Promise<string> {
  try {
    return (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 200)
  } catch {
    return ''
  }
}

/**
 * TG 频道站内搜索 Provider
 *
 * 走 t.me/s/<channel>?q=<关键词>（Telegram 服务端模糊检索，中文别名也能命中），
 * 经 CF Worker 反代 + HMAC 签名（proxySigner，与 telegramChannel.job 同链路）。
 * 返回带网盘链接的消息作为 SearchResult，由 PanCrawlService 的 extractPanLinks 统一提链。
 *
 * 局限：t.me/s 搜索不支持翻页——page>1 恒返回空（上层按空页终止翻页循环）。
 */
export class TgChannelProvider implements PanCrawlSearchProvider {
  private readonly channels: string[]
  private readonly timeoutMs: number
  private readonly maxMessages: number
  private readonly mirrorBaseOverride?: string
  private readonly fetchImpl?: typeof fetch
  private configRepo = new CronConfigRepository()

  constructor(options: TgChannelProviderOptions) {
    if (!options.channels?.length) throw new Error('TgChannelProvider: channels 不能为空')
    this.channels = options.channels
    this.timeoutMs = options.timeoutMs || 20000
    this.maxMessages = Math.min(50, Math.max(1, options.maxMessages || 20))
    this.mirrorBaseOverride = options.mirrorBase?.trim() || undefined
    this.fetchImpl = options.fetchImpl
  }

  private async resolveMirrorBase(): Promise<string> {
    // 显式 override 走同一校验（dev 测试注入合法 t.me/反代域），否则从 cron_config 严格解析（P0-1 fail fast）
    if (this.mirrorBaseOverride) return validateMirrorBase(this.mirrorBaseOverride)
    return loadMirrorBase(this.configRepo)
  }

  async search(query: string, page: number, suffix?: string): Promise<SearchPage> {
    // 站内检索用纯关键词：suffix（"网盘 夸克"等）在频道全文检索里只会杀死匹配
    const bareQuery = suffix ? query.replace(suffix, '').trim() : query
    const searchUrl = `t.me/s search: ${bareQuery}`
    if (page > 1) {
      return { results: [], searchUrl, page }
    }

    const mirrorBase = await this.resolveMirrorBase()
    const results: SearchResult[] = []
    for (const channel of this.channels) {
      const path = `/s/${channel}`
      const qs = new URLSearchParams({ q: bareQuery })
      // host 传完整 URL（isReverseProxyHost 内部解析 hostname），fight4beauty.com 域自动签名
      const signedHeaders = await buildSignedHeaders('GET', mirrorBase, path, { q: bareQuery })
      let html: string
      if (this.fetchImpl) {
        const res = await this.fetchImpl(`${mirrorBase}${path}?${qs.toString()}`, {
          headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9', ...signedHeaders }
        })
        // 与 requestWithTimeout 分支对齐：非 2xx 必须显式失败，否则错误响应体被当 HTML 解析成 0 条命中（静默成功）
        if (!res.ok) throw new Error(`TG 频道搜索 ${channel} HTTP ${res.status}: ${await readErrorSnippet(res)}`)
        html = await res.text()
      } else {
        const res = await requestWithTimeout(
          `${mirrorBase}${path}?${qs.toString()}`,
          { headers: { 'user-agent': UA, 'accept-language': 'zh-CN,zh;q=0.9', ...signedHeaders } },
          this.timeoutMs
        )
        if (!res.ok) throw new Error(`TG 频道搜索 ${channel} HTTP ${res.status}: ${await readErrorSnippet(res)}`)
        html = await res.text()
      }
      const messages = parseChannelMessages(html, channel).slice(0, this.maxMessages)
      for (const msg of messages) {
        const result = messageToSearchResult(msg, channel)
        if (result) results.push(result)
      }
    }
    detailOnlyLogger.trace(`[TgChannelProvider] q=${bareQuery} 频道=${this.channels.join(',')} 命中带链接消息 ${results.length} 条`)
    return { results, searchUrl, page: 1 }
  }
}
