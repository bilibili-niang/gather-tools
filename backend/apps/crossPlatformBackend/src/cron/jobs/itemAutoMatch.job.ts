/**
 * 条目自动匹配定时任务（2026-10-04）
 *
 * 扫描未匹配平台的标题键条目（matchStatus=pending），清洗标题后自动全平台搜索
 * （TMDB/优酷/Bangumi/Google Books/RAWG），命中收录到平台条目（海报/评分/简介回填，
 * 作品页/首页卡片补全），未命中标 notFound 不再重搜。管线产品化自
 * .temp/title-clean-rematch 重匹配脚本（notFound 66% 命中率验证）。
 *
 * 配置：batchSize 单次处理条数（搜索有外网调用，默认 200 控制单次时长）
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { itemAutoMatchService } from '@/service/Share/ItemAutoMatchService'

export interface ItemAutoMatchConfig {
  /** 单次处理条数 */
  batchSize: number
  /** 并发道数（1~8；搜索是网络 I/O，多道并行提速） */
  concurrency: number
}

export class ItemAutoMatchJob extends BaseJob {
  name = '条目自动匹配'
  type = 'itemAutoMatch'
  description =
    '扫描未匹配平台的条目，按标题自动搜索 TMDB/优酷/Bangumi 等并收录元数据（海报/评分/简介）；未命中标 notFound 不再重搜'

  async execute(config: ItemAutoMatchConfig, context: JobContext): Promise<JobResult> {
    void context
    const batchSize = Math.min(1000, Math.max(10, Number(config?.batchSize) || 200))
    const concurrency = Math.min(8, Math.max(1, Number(config?.concurrency) || 4))
    const summary = await itemAutoMatchService.runBatch(batchSize, concurrency)
    return {
      success: true,
      message: `自动匹配 ${summary.scanned} 条：收录 ${summary.adopted}，未命中 ${summary.missed}（标 notFound）`,
      data: summary
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'batchSize', label: '单次处理条数', type: 'number', default: 200, min: 10, max: 1000, required: true },
        { key: 'concurrency', label: '并发道数(1-8)', type: 'number', default: 4, min: 1, max: 8, required: false }
      ]
    }
  }
}
