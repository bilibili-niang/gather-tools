/**
 * 通用邮件发送器（2026-10-19 自 MailReportService 抽离——工作流 mailSend 节点复用同一 163 通道）
 *
 * 凭据单一数据源不变：cron_config key `mail_report_config`
 *   { smtpHost, smtpPort, smtpUser, smtpPass, from?, to: string[] }
 *   缺失任一必填项 → 抛 BusinessError（fail fast，不静默跳过）
 */
import { BusinessError } from '@behind/utils'
import CronConfigRepository from '@/repository/CronConfigRepository'

export interface MailReportConfig {
  smtpHost: string
  smtpPort: number
  smtpUser: string
  smtpPass: string
  /** 发件人显示，缺省用 smtpUser */
  from?: string
  /** 收件人列表 */
  to: string[]
}

export const MAIL_REPORT_CONFIG_KEY = 'mail_report_config'

export async function loadMailConfig(): Promise<MailReportConfig> {
  const repo = new CronConfigRepository()
  const cfg = await repo.getJson<MailReportConfig | null>(MAIL_REPORT_CONFIG_KEY, null)
  if (!cfg || !cfg.smtpHost || !cfg.smtpUser || !cfg.smtpPass || !Array.isArray(cfg.to) || cfg.to.length === 0) {
    throw new BusinessError('mail_report_config 未配置完整（smtpHost/smtpUser/smtpPass/to），请在 cron_config 表配置')
  }
  return cfg
}

export interface SendMailOptions {
  /** 收件人：字符串数组或逗号分隔串；缺省用配置默认收件人 */
  to?: string[] | string
  subject: string
  html?: string
  text?: string
}

/** 通用发送：日报与工作流邮件唯一入口（transporter 每次现建，量级极低不池化） */
export async function sendMail(options: SendMailOptions): Promise<{ to: string[] }> {
  const cfg = await loadMailConfig()
  const to = Array.isArray(options.to)
    ? options.to
    : options.to
      ? options.to.split(',').map(s => s.trim()).filter(Boolean)
      : cfg.to
  if (!to.length) throw new BusinessError('邮件收件人为空')
  if (!options.html && !options.text) throw new BusinessError('邮件内容为空（html/text 至少一项）')
  const nodemailer = await import('nodemailer')
  const transporter = nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort || 465,
    secure: (cfg.smtpPort || 465) === 465,
    auth: { user: cfg.smtpUser, pass: cfg.smtpPass }
  })
  await transporter.sendMail({
    from: cfg.from || cfg.smtpUser,
    to: to.join(','),
    subject: options.subject,
    text: options.text,
    html: options.html
  })
  return { to }
}
