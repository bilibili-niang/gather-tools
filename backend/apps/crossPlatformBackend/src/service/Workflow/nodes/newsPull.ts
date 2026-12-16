/**
 * 多源新闻并采节点（市场情报自动化 Workflow，需求 §5/§9.3/附录 C.3）
 *
 * 源：cls（财联社电报）/ wallstreetcn（见闻直播）/ jin10（金十）/ sina（新浪 7×24）/ eastmoney（东财快讯）。
 * 全源并采 → 跨源标题指纹去重 → 同指纹跨源双方标 multiSourceConfirmed（LLM 加权依据，§9.3）。
 * 单源失败记入 sourceStatus 不中断整轮（§11）。
 * 输出：{ news, sourceStatus, okCount, failCount, confirmedCount }
 */
import pLimit from 'p-limit'
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { interpolateText } from '../utils/template'
import { fetchClsNews, parseClsRoll } from '../utils/marketParsers/cls'
import { fetchWscNews, parseWscLives } from '../utils/marketParsers/wallstreetcn'
import { fetchJin10News, parseJin10FlashJs, parseJin10Items } from '../utils/marketParsers/jin10'
import { fetchSinaZhiboNews, parseSinaZhibo } from '../utils/marketParsers/sinaZhibo'
import { fetchEmFastNews, parseEmFastNews } from '../utils/marketParsers/eastmoney'
import { dedupeNews, type NormalizedNews } from '../utils/marketParsers/normalize'

interface NewsSourceDef {
  source: string
  limit?: number
}

export const newsPullNode: NodeExecutor = {
  type: 'newsPull',
  name: '新闻多源并采',
  icon: 'Newspaper',
  group: 'data',
  outputHint: '{ news, sourceStatus, okCount, failCount, confirmedCount }',
  configSchema: [
    {
      key: 'direction',
      label: '方向 key',
      type: 'text',
      required: true,
      placeholder: '{{run.directionKey}}',
      help: 'tech | bond_dividend_lowvol（支持 {{引用}}）'
    },
    {
      key: 'sources',
      label: '源配置',
      type: 'textarea',
      required: true,
      help: 'JSON 数组：[{"source":"cls","limit":20},{"source":"wallstreetcn"},{"source":"jin10"},{"source":"sina"},{"source":"eastmoney"}]'
    },
    { key: 'concurrency', label: '源并发上限', type: 'number', defaultValue: 3 }
  ],
  async run(ctx) {
    requireConfig(ctx, ['direction', 'sources'])
    const direction = interpolateText(String(ctx.config.direction), ctx.vars).trim()
    if (!direction) throw new NodeRunError('方向 key 解析后为空（检查 {{引用}} 是否命中）')
    const sourcesRaw = interpolateText(String(ctx.config.sources), ctx.vars)
    let sourceDefs: NewsSourceDef[]
    try {
      sourceDefs = JSON.parse(sourcesRaw)
    } catch {
      throw new NodeRunError(`源配置不是合法 JSON：${sourcesRaw.slice(0, 120)}`)
    }
    if (!Array.isArray(sourceDefs) || sourceDefs.length === 0) {
      throw new NodeRunError('源配置必须为非空 JSON 数组')
    }
    const concurrency = Math.max(1, Math.min(Number(ctx.config.concurrency) || 3, 5))
    const limit = pLimit(concurrency)
    const collected: NormalizedNews[] = []
    const sourceStatus: Record<string, string> = {}

    const pullOne = async (def: NewsSourceDef): Promise<void> => {
      const key = String(def.source ?? '').trim()
      const size = Math.max(1, Math.min(Number(def?.limit) || 20, 50))
      if (!key) {
        sourceStatus.unknown = 'failed:源配置缺少 source 字段'
        return
      }
      try {
        let pulled: NormalizedNews[]
        if (key === 'cls') {
          pulled = parseClsRoll(await fetchClsNews(size), { direction })
        } else if (key === 'wallstreetcn') {
          pulled = parseWscLives(await fetchWscNews(size), { direction })
        } else if (key === 'jin10') {
          pulled = parseJin10Items(parseJin10FlashJs(await fetchJin10News()), { direction })
        } else if (key === 'sina') {
          pulled = parseSinaZhibo(await fetchSinaZhiboNews(size), { direction })
        } else if (key === 'eastmoney') {
          pulled = parseEmFastNews(await fetchEmFastNews(size), { direction })
        } else {
          throw new NodeRunError(`未知新闻源：${key}（已注册：cls/wallstreetcn/jin10/sina/eastmoney）`)
        }
        collected.push(...pulled)
        sourceStatus[key] = 'ok'
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        sourceStatus[key] = `failed:${msg.slice(0, 160)}`
      }
    }

    await Promise.all(sourceDefs.map(def => limit(() => pullOne(def))))
    const news = dedupeNews(collected)
    const okCount = Object.values(sourceStatus).filter(s => s === 'ok').length
    return {
      news,
      sourceStatus,
      okCount,
      failCount: sourceDefs.length - okCount,
      confirmedCount: news.filter(n => n.extra.multiSourceConfirmed === true).length
    }
  }
}
