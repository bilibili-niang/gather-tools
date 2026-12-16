/**
 * TG 频道抓取服务（2026-10-22 自 job 下沉解耦）：
 * TelegramChannelJob（cron）与工作流 telegramChannelPull 节点共用同一实现，
 * 消除两侧逐字复制的「拉取→解析→游标增量→入库」循环（约 40 行 × 2）。
 * 解析真源：`PanCrawl/search/tgChannelPage.ts`（2026-10-27 收敛——原双实现已漂移，
 * 监听线缺 href 回拼丢锚文本链接，见 .docs/10-27/TG解析合并与平台注册表收敛方案.md §3.1）。
 */
import { requestWithTimeout, DESKTOP_UA } from '@/utils/httpFetch'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { buildSignedHeaders } from '@/service/Share/MetaProvider/proxySigner'
import { parseChannelMessages, parseResource } from '@/service/PanCrawl/search/tgChannelPage'
import { loadMirrorBase } from '@/service/PanCrawl/search/mirrorConfig'
import { info as logInfo, debug as logDebug, warn as logWarn } from '@/config/log4j'

const cronConfigRepo = new CronConfigRepository()

/** 抓取基址:可变配置走 cron_config(铁律 §8.1,运行时可改免重启)。
 *  键 telegramChannelMirror:生产配 CF Worker 反代基址(如 https://tg.fight4beauty.com);
 *  P0-1 fail fast 后不再静默回退:缺失/非法直接抛 BusinessError，dev 需显式配置 MIRROR_BASE_DEFAULT。 */
export const MIRROR_BASE_KEY = 'telegramChannelMirror'
export const MIRROR_BASE_DEFAULT = 'https://t.me'
export const FETCH_TIMEOUT_MS = 20_000
/** 游标键前缀:cron_config `telegramChannelCursor:<channel>` */
export const CURSOR_PREFIX = 'telegramChannelCursor:'

export interface ChannelPullStat {
  channel: string
  fetched: number
  parsed: number
  created: number
  skipped: number
  cursor: number
}

export interface PullChannelsResult {
  stats: ChannelPullStat[]
  hadError: boolean
  totalCreated: number
}

/**
 * 逐频道抓取增量并入库（job 与工作流节点的唯一实现）。
 * @param channels 频道 username 列表（不含 @）
 * @param jobId   入库管线溯源口径（cron 用 logId，工作流用 workflow:<runId>）
 */
export async function pullChannels(options: {
  channels: string[]
  jobId: string
  logPrefix?: string
}): Promise<PullChannelsResult> {
  const { channels, jobId, logPrefix = 'TelegramChannel' } = options
  const stats: ChannelPullStat[] = []
  let hadError = false

  const mirrorBase = await loadMirrorBase(cronConfigRepo)
  logInfo(`[${logPrefix}] 本轮 mirror=${mirrorBase} 频道=${channels.join(',')}`)
  for (const channel of channels) {
    // 失败现场（供 catch 结构化上报）；签名值绝不入日志，只留 ts 用于与 Worker 侧对时
    let signatureTs: string | undefined
    let httpStatus: number | undefined
    let bodySnippet: string | undefined
    try {
      // 反代需 HMAC 签名(proxySigner:fight4beauty.com 域自动签名,密钥 cron_config proxy_secret)
      // 注意:host 参数须传完整 URL(isReverseProxyHost 内部会 new URL 解析 hostname)
      const signedHeaders = await buildSignedHeaders('GET', mirrorBase, `/s/${channel}`, {})
      signatureTs = signedHeaders['X-Proxy-Timestamp']
      // 签名诊断为反代排查用的临时日志，降 debug（每轮×每频道一条 info 曾持续灌库）
      logDebug(`[${logPrefix}] ${channel} 签名诊断 ts=${signedHeaders['X-Proxy-Timestamp']} sig8=${String(signedHeaders['X-Proxy-Signature']).slice(0, 12)} path=/s/${channel}`)
      const res = await requestWithTimeout(
        `${mirrorBase}/s/${channel}`,
        { headers: { 'user-agent': DESKTOP_UA, 'accept-language': 'zh-CN,zh;q=0.9', ...signedHeaders } },
        FETCH_TIMEOUT_MS,
      )
      httpStatus = res.status
      if (!res.ok) {
        // P0-1 可观测性（方案 §1.3）：错误体前 200 字符入日志，区分 unknown host / signature mismatch / 上游 400
        bodySnippet = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 200)
        throw new Error(`HTTP ${res.status}: ${bodySnippet}`)
      }
      const html = await res.text()
      const messages = parseChannelMessages(html, channel)
      const cursorKey = `${CURSOR_PREFIX}${channel}`
      const cursor = Number((await cronConfigRepo.getJson<number>(cursorKey, 0)) ?? 0)
      const fresh = messages.filter((m) => m.id > cursor).sort((a, b) => a.id - b.id)

      let created = 0
      let skipped = 0
      for (const msg of fresh) {
        const parsed = parseResource(msg.text)
        if (!parsed) { skipped++; continue }
        for (const link of parsed.links) {
          try {
            const { created: isCreated } = await panCrawlService.persistResource(
              jobId,
              parsed.name ?? channel,
              parsed.name ?? channel,
              {
                url: link.url,
                extractCode: parsed.code,
                source: 'telegram',
                searchTitle: parsed.name ?? msg.text.slice(0, 60),
              },
            )
            if (isCreated) created++
          } catch (e) {
            // 单链接失败不阻断本频道(验活网络抖动等),记 warn 继续
            logWarn(`[${logPrefix}] ${channel}#${msg.id} 链接入库失败 ${link.url}: ${(e as Error).message?.slice(0, 80)}`)
          }
        }
      }
      const newCursor = fresh.length ? fresh[fresh.length - 1].id : cursor
      if (newCursor > cursor) await cronConfigRepo.setJson(cursorKey, newCursor, `TG 频道 ${channel} 抓取游标`)
      stats.push({ channel, fetched: messages.length, parsed: fresh.length, created, skipped, cursor: newCursor })
      logInfo(`[${logPrefix}] ${channel}: 页面 ${messages.length} 条,增量 ${fresh.length},入库 ${created},跳过 ${skipped},游标→${newCursor}`)
    } catch (e) {
      hadError = true
      // 结构化字段供 app_log.context 过滤定位；不含签名值/密钥，只有 ts 用于对时
      logWarn(`[${logPrefix}] ${channel} 抓取失败: ${(e as Error).message?.slice(0, 300)}`, {
        channel, mirrorBase, path: `/s/${channel}`, status: httpStatus, bodySnippet, signatureTs, jobId
      })
      stats.push({ channel, fetched: -1, parsed: -1, created: -1, skipped: -1, cursor: -1 })
    }
  }

  const okRows = stats.filter((s) => s.fetched >= 0)
  const totalCreated = okRows.reduce((sum, s) => sum + s.created, 0)
  return { stats, hadError, totalCreated }
}
