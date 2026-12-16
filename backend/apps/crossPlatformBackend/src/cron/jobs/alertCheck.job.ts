/**
 * 管线告警巡检定时任务（R12）
 *
 * 每 30 分钟巡检：调度连续失败 / 爬取任务连续失败 → webhook 通知（带节流）。
 * 配置存 cron_config（alert_config 键，管理端可改），webhookUrl 为空时只记录不发送。
 * 来源：.docs/09-10/攒点工具需求方向规划.md R12
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { alertService } from '@/service/Cron/AlertService'

export class AlertCheckJob extends BaseJob {
  name = '管线告警巡检'
  type = 'alertCheck'
  description = '巡检调度连续失败/爬取任务连续失败，超阈值经 webhook 告警（配置在 cron_config alert_config）'

  async execute(config: Record<string, never>, context: JobContext): Promise<JobResult> {
    void config, context
    const result = await alertService.checkAndNotify()

    if (!result.alerts.length) {
      return { success: true, message: '巡检完成，无异常', data: { alertCount: 0, sentCount: 0 } }
    }

    const titles = result.alerts.map(a => a.title).join('；')
    return {
      success: true,
      message: `命中 ${result.alerts.length} 项告警，发出 ${result.sent.length} 项：${titles}`,
      data: { alertCount: result.alerts.length, sentCount: result.sent.length, alerts: result.alerts, sent: result.sent }
    }
  }

  getConfigSchema(): ConfigSchema {
    // 阈值与 webhook 都在 cron_config alert_config（单一数据源），任务级无独立配置
    return { fields: [] }
  }
}
