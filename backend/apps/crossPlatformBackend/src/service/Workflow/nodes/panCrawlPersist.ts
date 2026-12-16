/**
 * 单条入库节点（业务原子，2026-10-21 P3 panCrawl 链）：
 * 复用 PanCrawlService.persistResource——规范化/urlHash 去重/验活拦截（INVALID 丢弃）/建树/TMDB 富化。
 * 设计为 forEach 循环体内单条粒度；配合上游 AI 智能去重节点可在入库前做语义判重。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import { interpolateValue, interpolateText, resolvePath } from '../utils/template'

export const panCrawlPersistNode: NodeExecutor = {
  type: 'panCrawlPersist',
  name: '单条入库',
  icon: 'SaveOutlined',
  group: 'business',
  outputHint: '{ shareId, created, title }（created=false = urlHash 去重或验活拦截）',
  configSchema: [
    { key: 'link', label: '链接引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项，含 url/extractCode/source/searchTitle）' },
    { key: 'title', label: '资源标题', type: 'text', required: true, placeholder: '{{s.title}}（入参或上游引用）' },
    {
      key: 'skipWhenDuplicate',
      label: 'AI 判重跳过（前置条件）',
      type: 'text',
      placeholder: '{{dup.json.duplicate}}（上游 AI 去重节点判定为 true 时跳过入库）',
      help: '循环体内先跑 llm 节点（AI智能去重判定模板）再入库——语义重复的变体标题在此拦下，urlHash 层只挡完全同链'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['link', 'title'])
    // AI 判重前置条件（可选）：引用解析为 true → 本条跳过入库（语义重复）
    if (ctx.config.skipWhenDuplicate) {
      const flag = resolvePath({ v: interpolateValue(String(ctx.config.skipWhenDuplicate), { scope: ctx.vars }) }, 'v')
      if (flag === true || flag === 'true') {
        return { skipped: true, title: interpolateText(String(ctx.config.title), ctx.vars) }
      }
    }
    const rawLink = typeof ctx.config.link === 'string' ? interpolateValue(ctx.config.link, { scope: ctx.vars }) : ctx.config.link
    const link = resolvePath({ v: rawLink }, 'v') as { url?: string; extractCode?: string | null; source?: string; searchTitle?: string } | null
    if (!link || !link.url) throw new NodeRunError('链接无效：缺少 url 字段（检查 link 引用是否指向搜索结果项）')
    const title = interpolateText(String(ctx.config.title), ctx.vars)
    const { share, created } = await (panCrawlService as any).persistResource(
      'workflow',
      title,
      title,
      {
        url: String(link.url),
        extractCode: link.extractCode ?? null,
        source: String(link.source || 'workflow'),
        searchTitle: String(link.searchTitle || title)
      }
    )
    return {
      shareId: share ? String((share as any).id) : null,
      created: !!created,
      title
    }
  }
}
