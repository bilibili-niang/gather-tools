/**
 * 邮件数据日报服务（2026-10-13 用户需求：每日 9:00/21:00 邮箱推送数据健康度/收录/队列/任务健康）
 *
 * 凭据单一数据源：cron_config key `mail_report_config`
 *   { smtpHost, smtpPort, smtpUser, smtpPass, from?, to: string[] }
 *   缺失任一必填项 → 抛 BusinessError（fail fast，不静默跳过——任务侧按失败落 cron_log）
 *
 * 数据口径：
 *   - 健康度：shareHealthService.collectMetrics()（与 shareHealth 快照同源）
 *   - 增量：自上次成功发送（cron_config `mail_report_last_sent_at`）以来的新增收录/建树/审查分布
 *   - 任务健康：现役任务（cron_job enabled=1）最近一轮状态
 *     workflowTrigger 任务的 cron_log 只记「已触发工作流」（触发即 success，工作流本身失败看不出来），
 *     故按 config.definitionId 回查 workflow_run 最近一次真实结果
 */
import { Op } from 'sequelize'
import CronConfigRepository from '@/repository/CronConfigRepository'
import ShareRepository from '@/repository/ShareRepository'
import db from '@/config/db'
import { literal } from 'sequelize'
import { shareHealthService } from '@/service/Share/ShareHealthService'
import { info as logInfo, error as logError } from '@/config/log4j'
import { renderReportText } from './renderReportText'
import { renderReportHtml } from './renderReportHtml'
import { sendMail, loadMailConfig, type MailReportConfig } from './mailer'

export type { MailReportConfig }
/** 兼容旧引用：配置 key 与加载/发送逻辑收敛在 mailer.ts（2026-10-19 抽离，工作流 mailSend 节点复用同一通道） */
export { MAIL_REPORT_CONFIG_KEY } from './mailer'
const LAST_SENT_KEY = 'mail_report_last_sent_at'

export interface ReportSection {
  title: string
  lines: string[]
}

export interface ReportData {
  generatedAt: string
  /** 增量窗口起点（上次发送时间，无记录则取 24h 前） */
  windowStart: string
  health: {
    total: number
    valid: number
    rates: { invalidRate: number; treeRate: number; tmdbRate: number; extractRate: number }
    gaps: { liveNoTree: number; tmdbMissing: number; quarkNoFid: number }
  }
  ingest: {
    newTotal: number
    byPlatform: Array<{ platform: string; n: number }>
    bySource: Array<{ source: string; n: number }>
  }
  pipeline: {
    treesBuilt: number
    reviewed: { passed: number; suspicious: number; offline_illegal: number }
    metaEnriched: number
  }
  backlog: {
    noTree: number
    aiReviewPending: number
    unbound: number
    suspiciousTotal: number
  }
  /** 现役任务（cron_job enabled）最近一轮状态；workflowTrigger 类型取其定义最近一次 workflow_run */
  jobHealth: Array<{ name: string; status: string; lastRunAt: string }>
}

export class MailReportService {
  private configRepo = new CronConfigRepository()
  /** 采集日报数据（窗口 = 上次成功发送 → now；无记录回看 24h） */
  async collectReport(): Promise<ReportData> {
    const shareRepo = new ShareRepository()
    const Share = db.models.Share

    const lastSentRow = await this.configRepo.getJson<string | null>(LAST_SENT_KEY, null)
    const windowStart = lastSentRow ? new Date(lastSentRow) : new Date(Date.now() - 24 * 3600_000)
    // 展示用北京时间（原 toISOString 是 UTC，却在前端文案里标注「北京时间」，偏差 8 小时）
    const since = new Date(windowStart).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    // 建树口径用 fileTree.probedAt（ISO 字符串，与 toISOString 字典序可比）；updatedAt 会被
    // 链接复检等任何字段刷新污染，把「窗口内只是被复检过的老资源」误计成建树产出
    const probedSinceLiteral = literal(`JSON_UNQUOTE(JSON_EXTRACT(\`share\`.\`fileTree\`,'$.probedAt')) >= '${windowStart.toISOString()}'`)

    const health = await shareHealthService.collectMetrics()

    const [ingestRows, sourceRows, treeRows, reviewRows, enrichRows, backlogRow, jobRows] = await Promise.all([
      Share.findAll({
        where: { deletedAt: null, createdAt: { [Op.gte]: windowStart } },
        attributes: ['platform', [db.fn('COUNT', db.col('id')), 'n']],
        group: ['platform'],
        raw: true
      }) as unknown as Array<{ platform: string; n: number }>,
      Share.findAll({
        where: { deletedAt: null, createdAt: { [Op.gte]: windowStart } },
        attributes: ['source', [db.fn('COUNT', db.col('id')), 'n']],
        group: ['source'],
        raw: true
      }) as unknown as Array<{ source: string; n: number }>,
      Share.count({ where: { deletedAt: null, hasTree: 1, [Op.and]: [probedSinceLiteral] } } as never),
      Share.findAll({
        where: { deletedAt: null, aiReviewedAt: { [Op.gte]: windowStart } },
        attributes: ['aiReviewStatus', [db.fn('COUNT', db.col('id')), 'n']],
        group: ['aiReviewStatus'],
        raw: true
      }) as unknown as Array<{ aiReviewStatus: string; n: number }>,
      // 刮削量：10-22 全量任务切工作流后 metaEnrich 不再写 cron_log（读它恒为 0，2026-11-13 日报 bug）。
      // 改读工作流「取富化队列」节点的批次条数（count 为标量，见 serializeStepIo 截断时保留标量），
      // 语义与原 cron_log 的「本批 N 条」一致 = 窗口内派发富化的资源条数
      db.query(
        `SELECT COALESCE(SUM(JSON_EXTRACT(output, '$.count')), 0) AS n
         FROM workflow_run_step
         WHERE nodeType = 'metaEnrichList' AND status = 'success' AND startedAt >= ?`,
        { replacements: [windowStart], type: 'SELECT' as never }
      ) as unknown as Promise<Array<{ n: string | number }>>,
      shareRepo.countNoTreeRows(),
      // 任务健康：现役 cron_job 逐行取最近一轮。workflowTrigger 的 cron_log 只记「已触发」
      // （触发即 success，工作流内部失败看不出来），故按 config.definitionId 回查 workflow_run 真实结果。
      // 原查询用 MAX(id) 在 CHAR(32) 随机 UUID 主键上取「最新」——UUID 无时序，恒取到老行再被
      // 12h 窗口滤光，返回 0 行（邮件「全部 0 个任务运行正常」的根因，2026-11-13）
      db.query(
        `SELECT j.name AS name,
                COALESCE(CASE WHEN j.type = 'workflowTrigger'
                  THEN (SELECT r.status FROM workflow_run r
                        WHERE r.definitionId = CAST(JSON_EXTRACT(j.config, '$.definitionId') AS UNSIGNED)
                        ORDER BY r.id DESC LIMIT 1)
                  ELSE j.lastRunStatus END, 'never') AS status,
                DATE_FORMAT(CASE WHEN j.type = 'workflowTrigger'
                  THEN (SELECT r.createdAt FROM workflow_run r
                        WHERE r.definitionId = CAST(JSON_EXTRACT(j.config, '$.definitionId') AS UNSIGNED)
                        ORDER BY r.id DESC LIMIT 1)
                  ELSE j.lastRunAt END, '%Y-%m-%d %H:%i') AS lastRunAt
         FROM cron_job j
         WHERE j.deletedAt IS NULL AND j.enabled = 1
         ORDER BY j.name`,
        { type: 'SELECT' as never }
      ) as unknown as Promise<Array<{ name: string; status: string; lastRunAt: string | null }>>
    ])

    const reviewMap = new Map(reviewRows.map(r => [r.aiReviewStatus, Number(r.n)]))
    const jobHealth = (await jobRows).map(r => ({
      name: r.name,
      status: r.status,
      lastRunAt: r.lastRunAt == null ? '—' : String(r.lastRunAt)
    }))
    const newTotal = ingestRows.reduce((s, r) => s + Number(r.n), 0)
    const metaEnriched = Number((await enrichRows)[0]?.n ?? 0)

    return {
      generatedAt: new Date().toISOString(),
      windowStart: since,
      health: {
        total: health.total,
        valid: health.linkStatus.valid,
        rates: health.rates,
        gaps: { liveNoTree: health.gaps.liveNoTree, tmdbMissing: health.gaps.tmdbMissing, quarkNoFid: health.gaps.quarkNoFid }
      },
      ingest: {
        newTotal,
        byPlatform: ingestRows.map(r => ({ platform: r.platform, n: Number(r.n) })).sort((a, b) => b.n - a.n),
        bySource: sourceRows.map(r => ({ source: r.source || 'unknown', n: Number(r.n) })).sort((a, b) => b.n - a.n)
      },
      pipeline: {
        treesBuilt: Number(treeRows),
        reviewed: {
          passed: reviewMap.get('passed') || 0,
          suspicious: reviewMap.get('suspicious') || 0,
          offline_illegal: reviewMap.get('offline_illegal') || 0
        },
        metaEnriched
      },
      backlog: {
        noTree: backlogRow,
        aiReviewPending: 0,
        unbound: 0,
        suspiciousTotal: 0
      },
      jobHealth
    }
  }

  /** 补齐待审类余量（独立查询，避免 collectReport 主链过长） */
  async fillBacklog(data: ReportData): Promise<ReportData> {
    const Share = db.models.Share
    const [pending, unbound, suspicious] = await Promise.all([
      Share.count({ where: { deletedAt: null, status: 0, aiReviewStatus: null } } as never) as unknown as Promise<number>,
      Share.count({ where: { deletedAt: null, aiReviewStatus: 'unbound' } } as never) as unknown as Promise<number>,
      Share.count({ where: { deletedAt: null, aiReviewStatus: 'suspicious' } } as never) as unknown as Promise<number>
    ])
    data.backlog.aiReviewPending = pending
    data.backlog.unbound = unbound
    data.backlog.suspiciousTotal = suspicious
    return data
  }

  async loadConfig(): Promise<MailReportConfig> {
    return loadMailConfig()
  }

  async send(data: ReportData): Promise<{ to: string[] }> {
    const bj = new Date(data.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
    const subject = `攒点工具数据日报 ${bj.slice(0, 10)} ${bj.slice(11, 16)}`
    const { to } = await sendMail({
      subject,
      text: renderReportText(data),
      html: renderReportHtml(data)
    })
    await this.configRepo.setJson(LAST_SENT_KEY, data.generatedAt, '邮件日报上次成功发送时间')
    logInfo(`[MailReport] 日报已发送至 ${to.join(',')}`)
    return { to }
  }

  /** 任务入口：采集 → 补齐 → 发送 */
  async run(): Promise<ReportData> {
    const data = await this.fillBacklog(await this.collectReport())
    try {
      await this.send(data)
    } catch (e: unknown) {
      logError(`[MailReport] 发送失败: ${(e as Error).message}`)
      throw e
    }
    return data
  }
}

export const mailReportService = new MailReportService()
