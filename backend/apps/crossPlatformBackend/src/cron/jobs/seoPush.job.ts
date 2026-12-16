/**
 * SEO 推送定时任务
 *
 * 复用现有 seoCronService.runCronPush（含限流 / 重试 / seo_push_log 落库），
 * 不重复实现推送循环。来源：.docs/08-26/定时任务系统需求实现文档.md §11.2（审查修订）
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { seoCronService } from '@/service/SeoCronService'
import type { SeoEngine } from '@/service/SeoCronService'

export interface SeoPushConfig {
  /** 推送引擎列表，缺省全量 */
  engines?: SeoEngine[]
}

const ALL_ENGINES: Array<{ value: string; label: string }> = [
  { value: 'bing', label: 'Bing' },
  { value: 'indexnow', label: 'IndexNow' },
  { value: 'yandex', label: 'Yandex' },
  { value: 'baidu', label: '百度' }
]

export class SeoPushJob extends BaseJob {
  name = 'SEO 推送'
  type = 'seoPush'
  description = '收集站点活跃 URL 并推送到搜索引擎'

  async execute(config: SeoPushConfig, context: JobContext): Promise<JobResult> {
    // 默认引擎去掉 google_sitemap：Google ping 端点 2023 年废弃，恒 fail 只刷日志；
    // Google 覆盖走 GSC 人工提交 sitemap（2026-11-20 双域名改造）
    const engines: SeoEngine[] = config?.engines?.length ? config.engines : ['bing', 'indexnow', 'yandex', 'baidu']

    const summary = await seoCronService.runCronPush(
      context.triggerType === 'manual' ? 'manual' : 'cron',
      engines
    )

    const okCount = summary.engines.filter(e => e.fail === 0).length
    // 全引擎 0 成功判失败（与工作流 seoPushEngines 节点同口径，2026-11-13）
    const totalOk = summary.engines.reduce((sum, e) => sum + e.ok, 0)
    const success = totalOk > 0
    return {
      success,
      message: success
        ? `推送完成：${okCount}/${summary.engines.length} 个引擎成功，共 ${summary.totalUrls} 条 URL`
        : `推送失败：全部引擎 0 成功（${summary.engines.map(e => `${e.engine} fail=${e.fail}`).join('、')}），共 ${summary.totalUrls} 条 URL`,
      data: {
        totalUrls: summary.totalUrls,
        durationMs: summary.durationMs,
        engines: summary.engines
      }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        {
          key: 'engines',
          label: '推送引擎',
          type: 'select',
          multiple: true,
          options: ALL_ENGINES,
          placeholder: '留空则全量推送'
        }
      ]
    }
  }
}
