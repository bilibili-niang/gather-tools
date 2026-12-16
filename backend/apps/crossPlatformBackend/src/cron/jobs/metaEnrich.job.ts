/**
 * 资源刮削定时任务（metaEnrich，2026-10-10）
 *
 * 用户需求：根据资源文件树自动识别内容类型，走不同的接口去刮削。
 *   书籍树（pdf/epub 主导）→ Google Books → 豆瓣
 *   影视树 → 树×TMDB 别名池置信匹配 → 标题搜 TMDB（持久缓存）→ 日文特征 Bangumi → 优酷
 * 队列 = metaMatchStatus='unmatched' + hasTree + 非失效链（建树完成即入队，流水线衔接）。
 * 不打网盘接口（树/标题全用库内数据），外部请求只有元数据源。
 *
 * 全局单任务锁（SequentialItemJob）：批次进行中重复触发复用 jobId；每批 ≤1000、800ms 间隔。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { metaEnrichService } from '@/service/Share/MetaEnrichService'
import { info as logInfo } from '@/config/log4j'

export interface MetaEnrichConfig {
  /** 每批定量条数（默认 200；服务端硬上限 1000） */
  batchLimit: number
}

export class MetaEnrichJob extends BaseJob {
  name = '资源刮削'
  type = 'metaEnrich'
  description =
    '按文件树自动识别内容类型并路由多源刮削：书籍树走 Google Books/豆瓣，影视树走 TMDB 树匹配/标题搜索/优酷，日文特征走 Bangumi；只处理已建树且从未刮削的资源'

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'batchLimit', label: '每批定量条数', type: 'number', default: 200, min: 10, max: 1000, required: false }
      ]
    }
  }

  async execute(config: MetaEnrichConfig, context: JobContext): Promise<JobResult> {
    void context
    const limit = Math.min(1000, Math.max(10, Math.floor(Number(config?.batchLimit) || 200)))
    const remaining = await metaEnrichService.countQueue()
    if (remaining === 0) {
      return { success: true, message: '刮削队列已清空（无「已建树且未刮削」的待处理资源）', data: { remaining, total: 0 } }
    }

    const start = await metaEnrichService.startJob({ limit })
    if (!start.jobId) {
      return { success: true, message: `队列余量 ${remaining} 条但本批无可处理条目（可能均为进行中）`, data: { remaining, total: 0 } }
    }
    logInfo(`[MetaEnrichJob] 批次触发 jobId=${start.jobId} 定量 ${start.total}/${limit}（余量 ${remaining}）${start.reused ? '（复用进行中）' : ''}`)
    return {
      success: true,
      message: `刮削批次已触发：本批 ${start.total} 条（队列余量 ${remaining}）${start.reused ? '；已有批次进行中，已复用' : ''}`,
      data: { remaining, total: start.total, reused: start.reused }
    }
  }
}
