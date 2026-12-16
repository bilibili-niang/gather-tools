/**
 * 邮件数据日报定时任务（2026-10-13 用户需求：每日 9:00/21:00 邮箱推送）
 *
 * 内容：数据健康度 / 收录增量 / 流水线产出 / 队列积压 / 定时任务健康（口径见 MailReportService）。
 * SMTP 凭据单一数据源：cron_config key `mail_report_config`
 *   { smtpHost, smtpPort(465), smtpUser, smtpPass, to: string[] }（163 邮箱用授权码，非登录密码）
 * 缺配置 → 任务失败落 cron_log（管理端可见），不静默。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { mailReportService } from '@/service/Report/MailReportService'

export interface MailReportConfig {
  /** 只采集渲染不发送（诊断用） */
  dryRun: boolean
}

export class MailReportJob extends BaseJob {
  name = '邮件数据日报'
  type = 'mailReport'
  description = '每日定时邮箱推送数据日报：健康度/收录增量/流水线产出/队列积压/任务健康；SMTP 凭据存 cron_config mail_report_config'

  async execute(config: MailReportConfig, context: JobContext): Promise<JobResult> {
    void context
    const { dryRun = false } = config || {}
    const data = await mailReportService.fillBacklog(await mailReportService.collectReport())
    if (dryRun) {
      return { success: true, message: `dryRun 采集完成（未发送）：新增 ${data.ingest.newTotal}，总数 ${data.health.total}`, data }
    }
    const { to } = await mailReportService.send(data)
    return {
      success: true,
      message: `日报已发送至 ${to.join(',')}：新增 ${data.ingest.newTotal} / 总数 ${data.health.total} / 建树率 ${data.health.rates.treeRate}%`,
      data
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'dryRun', label: '只采集不发送（诊断用）', type: 'boolean', default: false }
      ]
    }
  }

  /** 凭据未配置时探活直接失败，落 cron_log 可见 */
  async preCheck(): Promise<boolean> {
    try {
      await mailReportService.loadConfig()
      return true
    } catch {
      return false
    }
  }
}
