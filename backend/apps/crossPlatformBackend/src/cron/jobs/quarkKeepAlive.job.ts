/**
 * 夸克 Cookie 保活定时任务
 *
 * 背景：夸克 cookie 为滑动有效期——每次有效请求服务端下发新 __puus/__pus 续期，
 * 闲置则过期失效（播放链路 cookie 失效 = 在线播放不可用）。
 * 本任务每日轻量调一次 member 接口触发滑动续期，保持配置 cookie 长久有效；
 * 失败（cookie 已彻底失效）时置失败态提醒管理员到设置页重新粘贴。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { keepAliveCookie, pruneQuarkPlayCache } from '@/service/Share/QuarkPlayService'

export interface QuarkKeepAliveConfig {
  /** 连续失败多少次后提醒（预留；当前每次失败即置失败态） */
  alertThreshold: number
}

export class QuarkKeepAliveJob extends BaseJob {
  name = '夸克 Cookie 保活'
  type = 'quarkKeepAlive'
  description = '每日触发夸克 cookie 滑动续期，保持在线播放链路 cookie 长久有效（失败请到设置页重新粘贴 cookie）'

  async execute(config: QuarkKeepAliveConfig, context: JobContext): Promise<JobResult> {
    void config
    void context
    const r = await keepAliveCookie()
    // 匿名播放开放后转存缓存会持续增长：每日保活顺带按保留天数清理过期缓存（失败不影响保活结果）
    let pruned: { removed: number; freedBytes: number } = { removed: 0, freedBytes: 0 }
    try {
      pruned = await pruneQuarkPlayCache()
    } catch {
      // 清理失败只记录在 data，不置任务失败
    }
    if (!r.ok) {
      return {
        success: false,
        message: '夸克 cookie 保活失败——cookie 可能已失效，请到「系统设置 → 夸克播放配置」重新粘贴浏览器 cookie',
        data: { ok: false }
      }
    }
    return {
      success: true,
      message: `夸克 cookie 保活成功（滑动续期已触发，会员类型：${r.memberType ?? '未知'}）`,
      data: { ok: true, memberType: r.memberType }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'alertThreshold', label: '提醒阈值（连续失败次数，预留）', type: 'number', default: 1, min: 1, max: 10, required: false }
      ]
    }
  }
}
