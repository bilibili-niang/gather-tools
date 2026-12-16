/**
 * 搜索抓取节点（业务原子，2026-10-21 P3 panCrawl 链）：
 * 复用 PanCrawlService.searchPanLinks（搜索 provider + 页面候选探索 + 网盘链接抽取）。
 * 输出 links 数组供 forEach + 「单条入库」消费；AI 智能去重可在入库前对候选做语义判定。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import { interpolateText } from '../utils/template'

export const panCrawlSearchNode: NodeExecutor = {
  type: 'panCrawlSearch',
  name: '搜索抓取',
  icon: 'SearchOutlined',
  group: 'business',
  outputHint: '{ query, links, count }（links 每项含 url/extractCode/source/searchTitle）',
  configSchema: [
    { key: 'keyword', label: '搜索关键词', type: 'text', required: true, placeholder: '{{item.title}} 或字面量' },
    { key: 'searchSuffix', label: '搜索后缀', type: 'text', placeholder: '如：夸克网盘' },
    { key: 'maxLinks', label: '最多取多少条链接', type: 'number', defaultValue: 8 }
  ],
  async run(ctx) {
    requireConfig(ctx, ['keyword'])
    const keyword = interpolateText(String(ctx.config.keyword), ctx.vars)
    const searchSuffix = ctx.config.searchSuffix ? interpolateText(String(ctx.config.searchSuffix), ctx.vars) : undefined
    const maxLinks = Math.min(Math.max(1, Number(ctx.config.maxLinks || 8)), 20)
    const { query, links } = await panCrawlService.searchPanLinks(keyword, searchSuffix, maxLinks)
    if (!links.length) throw new NodeRunError(`搜索「${query}」未抽取到网盘链接`)
    return { query, links: links as unknown as Record<string, any>[], count: links.length }
  }
}
