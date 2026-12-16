/**
 * 发送日报节点（业务方法节点，2026-10-22 拆分自 mailReport 整节点）：
 * 单一逻辑 = mailReportService.send(数据)；dryRun=true 只回显统计不发送。
 * data 参数支持 {{mailReportCollect}} 动态引用上游采集结果。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { mailReportService } from '@/service/Report/MailReportService'
import { interpolateValue } from '../utils/template'

export const mailReportSendNode: NodeExecutor = {
  type: 'mailReportSend',
  name: '发送数据日报',
  icon: 'MailOutlined',
  group: 'business',
  outputHint: '{ dryRun, to, newTotal, total }',
  configSchema: [
    { key: 'data', label: '日报数据', type: 'textarea', required: true, placeholder: '{{mailReportCollect}}（上游采集输出）' },
    { key: 'dryRun', label: '只采集不发送', type: 'boolean', defaultValue: false }
  ],
  async run(ctx) {
    requireConfig(ctx, ['data'])
    const raw = interpolateValue(String(ctx.config.data), { scope: ctx.vars })
    const data = typeof raw === 'object' && raw !== null ? (raw as Record<string, any>) : JSON.parse(String(raw))
    if (ctx.config.dryRun === true || ctx.config.dryRun === 'true') {
      return { dryRun: true, newTotal: (data as any)?.ingest?.newTotal ?? null, total: (data as any)?.health?.total ?? null, to: [] }
    }
    const { to } = await mailReportService.send(data as never)
    return {
      dryRun: false,
      to,
      newTotal: (data as any)?.ingest?.newTotal ?? null,
      total: (data as any)?.health?.total ?? null
    }
  }
}
