/**
 * 创建自动爬取任务节点（业务方法节点，2026-10-22 拆分自 panCrawl 整节点）：
 * 单一逻辑 = panCrawlService.createTask('system', auto 模式)（内部自动异步启动）。
 * 参数与生效口径一致（keywordLimit/cooldownDays/autoImport 已由 service 写死常量）。
 * 输出 { taskId }。
 */
import type { NodeExecutor } from '../types'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'

const toList = (raw: unknown): string[] | undefined => {
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean)
  const s = String(raw ?? '').trim()
  return s ? s.split(',').map(x => x.trim()).filter(Boolean) : undefined
}

export const panCrawlCreateTaskNode: NodeExecutor = {
  type: 'panCrawlCreateTask',
  name: '创建自动爬取任务',
  icon: 'ThunderboltOutlined',
  group: 'business',
  outputHint: '{ taskId }（auto 模式，创建即异步启动）',
  configSchema: [
    { key: 'pageLimit', label: '每关键词翻页数', type: 'number', defaultValue: 1 },
    { key: 'searchSuffix', label: '搜索后缀', type: 'text', placeholder: '可选' },
    { key: 'keywordSources', label: '关键词来源（逗号分隔）', type: 'text', placeholder: '如 douban,maoyan' },
    { key: 'doubanTags', label: '豆瓣标签（逗号分隔）', type: 'text', placeholder: '如 热门,高分' }
  ],
  async run(ctx) {
    const task = await panCrawlService.createTask('system', {
      mode: 'auto',
      pageLimit: Number(ctx.config.pageLimit) || 1,
      searchSuffix: ctx.config.searchSuffix || undefined,
      keywordSources: toList(ctx.config.keywordSources),
      doubanTags: toList(ctx.config.doubanTags),
      remark: '工作流触发'
    } as never)
    return { taskId: (task as any)?.id ?? null }
  }
}
