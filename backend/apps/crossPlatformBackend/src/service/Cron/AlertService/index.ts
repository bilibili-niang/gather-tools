/**
 * 管线告警 Service（R12）
 *
 * 巡检型（不内联调度钩子）：alertCheck job 每 30 分钟调一次 checkAndNotify。
 * 检查项 v1：
 *   1. 调度连续失败 —— enabled cron_job 中 lastRunStatus='failed'，且其 cron_log 最近 N 条 scheduled 执行全 failed
 *   2. 爬取任务连续失败 —— pan_crawl_task 最近 N 条（时间倒序）status='failed'
 * 配置（cron_config key=alert_config，零兜底单一数据源）：
 *   { webhookUrl, consecutiveFailures=3, taskConsecutiveFailures=3, throttleMinutes=60 }
 *   webhookUrl 为空 = 只记录不发送（未配渠道静默降级，不报错）
 * 节流状态（cron_config key=alert_state）：{ lastAlertAt: { [alertKey]: iso } }
 * 来源：.docs/09-10/攒点工具需求方向规划.md R12
 */
import CronConfigRepository from '@/repository/CronConfigRepository'
import CronJobRepository from '@/repository/CronJobRepository'
import CronLogRepository from '@/repository/CronLogRepository'
import PanCrawlTaskRepository from '@/repository/PanCrawlTaskRepository'
import { error as logError, info as logInfo } from '@/config/log4j'

export interface AlertConfig {
  webhookUrl: string
  consecutiveFailures: number
  taskConsecutiveFailures: number
  throttleMinutes: number
}

export interface AlertItem {
  key: string
  title: string
  detail: string
}

export interface CheckResult {
  alerts: AlertItem[]         // 本轮命中的告警（含被节流抑制的，sent=false 区分）
  sent: string[]              // 实际发出的 alertKey
  config: Required<Pick<AlertConfig, 'consecutiveFailures' | 'taskConsecutiveFailures' | 'throttleMinutes'>> & { webhookUrl: string }
}

const DEFAULT_ALERT_CONFIG: AlertConfig = {
  webhookUrl: '',
  consecutiveFailures: 3,
  taskConsecutiveFailures: 3,
  throttleMinutes: 60
}

const CONFIG_KEY = 'alert_config'
const STATE_KEY = 'alert_state'

export default class AlertService {
  private configRepo = new CronConfigRepository()
  private cronJobRepo = new CronJobRepository()
  private cronLogRepo = new CronLogRepository()
  private panCrawlTaskRepo = new PanCrawlTaskRepository()

  async getAlertConfig(): Promise<AlertConfig> {
    return this.configRepo.getJson<AlertConfig>(CONFIG_KEY, DEFAULT_ALERT_CONFIG)
  }

  async updateAlertConfig(data: Partial<AlertConfig>): Promise<AlertConfig> {
    const current = await this.getAlertConfig()
    const next: AlertConfig = {
      webhookUrl: data.webhookUrl ?? current.webhookUrl,
      consecutiveFailures: data.consecutiveFailures ?? current.consecutiveFailures,
      taskConsecutiveFailures: data.taskConsecutiveFailures ?? current.taskConsecutiveFailures,
      throttleMinutes: data.throttleMinutes ?? current.throttleMinutes
    }
    await this.configRepo.setJson(CONFIG_KEY, next, '管线告警配置（R12）')
    return next
  }

  /** 巡检主入口：查隐患 → 节流过滤 → 发送 → 记状态 */
  async checkAndNotify(): Promise<CheckResult> {
    const config = await this.getAlertConfig()
    const alerts: AlertItem[] = []

    // 1. 调度连续失败
    const failedJobs = await this.cronJobRepo.listEnabledFailed()

    for (const job of failedJobs) {
      const consecutive = await this.countConsecutiveScheduledFailures(job.id)
      if (consecutive >= config.consecutiveFailures) {
        alerts.push({
          key: `job:${job.id}`,
          title: `定时任务连续失败 ${consecutive} 次：${job.name}`,
          detail: String(job.lastRunMessage || '').slice(0, 200) || '（无失败信息）'
        })
      }
    }

    // 2. 爬取任务连续失败
    const taskFailures = await this.countConsecutiveTaskFailures()
    if (taskFailures.count >= config.taskConsecutiveFailures) {
      alerts.push({
        key: 'pantask:panCrawl',
        title: `爬取任务连续失败 ${taskFailures.count} 次`,
        detail: taskFailures.lastMessage
          ? `最近失败原因：${taskFailures.lastMessage.slice(0, 200)}`
          : '（无失败信息）'
      })
    }

    if (!alerts.length) {
      return { alerts: [], sent: [], config: { ...DEFAULT_ALERT_CONFIG, ...config } }
    }

    // 节流过滤
    const state = await this.configRepo.getJson<{ lastAlertAt?: Record<string, string> }>(STATE_KEY, {})
    const now = Date.now()
    const throttleMs = Math.max(1, config.throttleMinutes) * 60 * 1000
    const toSend = alerts.filter(a => {
      const last = state.lastAlertAt?.[a.key] ? new Date(state.lastAlertAt[a.key]).getTime() : 0
      return now - last >= throttleMs
    })

    // 发送（webhookUrl 未配置 = 静默只记录）
    // 仅"实际发送成功"才推进节流时钟——否则先空跑记录、后配 webhook 会有一小时发不出的空窗
    const sent: string[] = []
    for (const alert of toSend) {
      if (config.webhookUrl) {
        const ok = await this.sendWebhook(alert, config.webhookUrl)
        if (ok) sent.push(alert.key)
      } else {
        logInfo(`[AlertService] 告警命中（未配置 webhookUrl，仅记录）: ${alert.title} | ${alert.detail}`)
      }
    }

    // 只对已发送/已记录的 key 推进节流时钟
    if (sent.length) {
      const nextState = { ...state, lastAlertAt: { ...(state.lastAlertAt || {}) } }
      for (const key of sent) nextState.lastAlertAt[key] = new Date(now).toISOString()
      await this.configRepo.setJson(STATE_KEY, nextState, '管线告警节流状态（R12）')
    }

    logInfo(`[AlertService] 巡检完成：命中 ${alerts.length}，发出/记录 ${sent.length}`)
    return { alerts, sent, config: { ...DEFAULT_ALERT_CONFIG, ...config } }
  }

  /** 某 jobId 最近 scheduled 执行（新 → 旧）开头的连续 failed 数 */
  private async countConsecutiveScheduledFailures(jobId: string): Promise<number> {
    const statuses = await this.cronLogRepo.listRecentScheduledStatuses(jobId, 20)

    let n = 0
    for (const status of statuses) {
      if (status === 'failed') n++
      else break // 遇到任何非 failed（success/skip/running）即断连击
    }
    return n
  }

  /** pan_crawl_task 最近 N 条（新 → 旧）开头的连续 failed 数 + 最近失败原因 */
  private async countConsecutiveTaskFailures(): Promise<{ count: number; lastMessage: string | null }> {
    const rows = await this.panCrawlTaskRepo.listRecentWithErrors(20)

    let n = 0
    for (const row of rows) {
      if (row.status === 'failed') n++
      else break
    }
    const lastFailed = rows.find(r => r.status === 'failed')
    return { count: n, lastMessage: lastFailed?.errorMessage ? String(lastFailed.errorMessage) : null }
  }

  /** 通用 webhook POST：{title, text, timestamp, source}。失败只记日志不抛（告警不能影响主流程） */
  private async sendWebhook(alert: AlertItem, webhookUrl: string): Promise<boolean> {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 5000)
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: alert.title,
          text: alert.detail,
          timestamp: new Date().toISOString(),
          source: 'zandian-pipeline'
        }),
        signal: controller.signal
      })
      clearTimeout(timer)
      if (!res.ok) {
        logError(`[AlertService] webhook 响应异常 ${res.status}: ${alert.title}`)
        return false
      }
      logInfo(`[AlertService] 告警已发送: ${alert.title}`)
      return true
    } catch (e: any) {
      logError(`[AlertService] webhook 发送失败（${e?.message || e}）: ${alert.title}`)
      return false
    }
  }
}

export const alertService = new AlertService()
