/**
 * SEO 收集 URL 节点（业务方法节点，2026-10-22 拆分自 seoPush 整节点）：
 * 单一逻辑 = SeoCronService.collectUrlsBySite()（静态页 + 活跃页 + 资源详情全量，去重，按站点分组）。
 * 输出 { siteGroups, count } 给下游 seoPushEngines 推送（{{引用}} 动态传参）。
 *
 * 2026-11-20 双域名：输出由平铺 urls 改为按站点分组 siteGroups（www / zandian 各一份），
 * 下游 seoPushEngines 逐站点 × 逐引擎推送。
 */
import type { NodeExecutor } from '../types'
import { seoCronService } from '@/service/SeoCronService'

export const seoCollectUrlsNode: NodeExecutor = {
  type: 'seoCollectUrls',
  name: 'SEO 收集 URL',
  icon: 'LinkOutlined',
  group: 'business',
  outputHint: '{ siteGroups: [{ siteBase, urls }], count }（按站点分组的待推送 URL）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const siteGroups = await seoCronService.collectUrlsBySite()
    const count = siteGroups.reduce((sum, g) => sum + g.urls.length, 0)
    return { siteGroups, count }
  }
}
