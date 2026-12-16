/**
 * SEO 引擎推送节点（业务方法节点，2026-10-22 拆分自 seoPush 整节点）：
 * 单一逻辑 = 对上游站点分组逐站点 × 逐引擎串行推送（限流/重试/落库 seo_push_log 内聚在 service）。
 *
 * 参数：engines（逗号分隔，空=全量）、triggerType；siteGroups 支持 {{引用}} 动态传入。
 * 2026-11-20 双域名：入参由平铺 urls 改为按站点分组 siteGroups，引擎按站点传 host/site。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { seoCronService } from '@/service/SeoCronService'
import { interpolateValue } from '../utils/template'

const ENGINES = ['bing', 'indexnow', 'yandex', 'google_sitemap', 'baidu'] as const

export const seoPushEnginesNode: NodeExecutor = {
  type: 'seoPushEngines',
  name: 'SEO 引擎推送',
  icon: 'SendOutlined',
  group: 'business',
  outputHint: '{ totalUrls, engines: [{ engine, ok, fail, durationMs }] }',
  configSchema: [
    {
      key: 'siteGroups',
      label: '站点分组（数组引用或 JSON 字面量）',
      type: 'textarea',
      required: true,
      placeholder: '{{seoCollectUrls.siteGroups}}（推荐）或 [{"siteBase":"https://www.fight4beauty.com","urls":["..."]}]'
    },
    { key: 'engines', label: '推送引擎（逗号分隔；空=全量）', type: 'text', placeholder: 'bing,indexnow,yandex,baidu' },
    {
      key: 'triggerType',
      label: '触发来源（推送日志落库口径）',
      type: 'select',
      defaultValue: 'cron',
      options: [
        { label: 'cron', value: 'cron' },
        { label: 'manual', value: 'manual' },
        { label: 'content_change', value: 'content_change' }
      ]
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['siteGroups'])
    const parsed = interpolateValue(String(ctx.config.siteGroups), { scope: ctx.vars })

    // 归一化为站点分组；siteBase 为空的分组由 service 归主站（pushSiteGroups 内 resolveSiteBases）
    let siteGroups: Array<{ siteBase: string; urls: string[] }> = []
    if (Array.isArray(parsed)) {
      // 纯字符串数组（旧形态平铺 URL 列表）：整组归主站
      if (parsed.length > 0 && parsed.every((x) => typeof x === 'string')) {
        siteGroups = [{ siteBase: '', urls: parsed as string[] }]
      } else {
        siteGroups = parsed.map((item) => {
          const obj = (typeof item === 'object' && item !== null ? item : {}) as {
            siteBase?: unknown
            urls?: unknown
          }
          const urls = Array.isArray(obj.urls) ? obj.urls.map(String) : []
          return { siteBase: String(obj.siteBase || ''), urls }
        })
      }
    } else if (typeof parsed === 'string' && parsed.trim()) {
      // 逗号分隔字面量：平铺 URL 列表，归主站
      siteGroups = [{ siteBase: '', urls: parsed.split(',').map((s) => s.trim()).filter(Boolean) }]
    }

    const totalUrls = siteGroups.reduce((sum, g) => sum + g.urls.length, 0)
    if (!totalUrls) throw new NodeRunError('URL 列表为空（检查上游 seoCollectUrls 输出或字面量）')

    const engines = String(ctx.config.engines || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .filter(e => (ENGINES as readonly string[]).includes(e))
    const engineList = (engines.length ? engines : [...ENGINES]) as typeof ENGINES[number][]
    const triggerType = (['cron', 'manual', 'content_change'] as const).includes(ctx.config.triggerType)
      ? ctx.config.triggerType
      : 'cron'

    const summary = await seoCronService.pushSiteGroups(triggerType, engineList, siteGroups)
    // 全引擎 0 成功 = 推送整体失败：抛错让 run 判 failed（RunEngine 失败自动投站内信），
    // 不再「成功地失败」（2026-11-13 修复——此前 google_sitemap 废弃端点每日 ok=0 仍判 success）
    const totalOk = summary.engines.reduce((sum, e) => sum + e.ok, 0)
    if (totalOk === 0) {
      const detail = summary.engines
        .map((e) => `${e.engine} ok=${e.ok}/fail=${e.fail}${e.error ? `（${e.error}）` : ''}`)
        .join('；')
      throw new NodeRunError(`全部引擎推送失败（共 ${summary.totalUrls} 条）：${detail}`)
    }
    return {
      totalUrls: summary.totalUrls,
      durationMs: summary.durationMs,
      engines: summary.engines.map(e => ({ engine: e.engine, ok: e.ok, fail: e.fail, durationMs: e.durationMs }))
    }
  }
}
