/**
 * 夸克直链预热定时任务（2026-10-17，在线播放优化第二步）
 *
 * 直链缓存（QuarkPlayService directUrlCache）2.5 小时有效：过期后用户首播/拖动会重新走
 * 「token → 逐层定位 → 转存 → 取直链」全链路（10~20s），表现为点播/拖动突然卡数秒。
 * 本任务按 userPlayHistory 最近播放记录取热门 (shareId, fid) 对，逐条调 ensureFreshDirectUrl
 * 保温缓存——用户首播与拖动直接命中缓存（1~2s）。方案：.docs/10-14/夸克网盘在线播放优化方案.md §方案B
 */
import { col, fn, literal } from 'sequelize'
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import UserPlayHistory from '@/schema/user/UserPlayHistory'
import { warmDirectUrls } from '@/service/Share/QuarkPlayService'

export interface QuarkDirectUrlWarmConfig {
  /** 单次预热条数（每条一次夸克 download 直链请求，控制外部调用量） */
  limit: number
}

export class QuarkDirectUrlWarmJob extends BaseJob {
  name = '夸克直链预热'
  type = 'quarkDirectUrlWarm'
  description =
    '按最近播放记录预热热门视频的夸克 CDN 直链缓存（2.5h 有效），首播/拖动免走 10~20s 全链路'

  async execute(config: QuarkDirectUrlWarmConfig, context: JobContext): Promise<JobResult> {
    void context
    const limit = Math.min(100, Math.max(1, Number(config?.limit) || 20))
    const rows = await UserPlayHistory.findAll({
      attributes: ['shareId', 'fid', [fn('MAX', col('updatedAt')), 'lastPlayed']],
      where: { platform: 'QUARK' },
      group: ['shareId', 'fid'],
      order: [[literal('`lastPlayed`'), 'DESC']],
      limit
    })
    if (rows.length === 0) {
      return { success: true, message: '暂无夸克播放记录，无需预热', data: { warmed: 0, failed: 0 } }
    }
    const results = await warmDirectUrls(rows.map((r) => ({ shareId: r.shareId, fid: r.fid })))
    const warmed = results.filter((r) => r.ok).length
    const failedList = results.filter((r) => !r.ok).map((r) => `${r.shareId}/${r.fid}: ${r.message}`)
    return {
      success: true,
      message: `直链预热完成：成功 ${warmed}，失败 ${results.length - warmed}`,
      data: { warmed, failed: results.length - warmed, failedList }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'limit', label: '单次预热条数', type: 'number', default: 20, min: 1, max: 100, required: true }
      ]
    }
  }
}
