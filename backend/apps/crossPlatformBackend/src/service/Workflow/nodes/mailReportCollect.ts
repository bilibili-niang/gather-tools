/**
 * 采集日报数据节点（业务方法节点，2026-10-22 拆分自 mailReport 整节点）：
 * 单一逻辑 = collectReport() + fillBacklog()（只读采集 + 补洞）。输出完整日报数据对象。
 */
import type { NodeExecutor } from '../types'
import { mailReportService } from '@/service/Report/MailReportService'

export const mailReportCollectNode: NodeExecutor = {
  type: 'mailReportCollect',
  name: '采集日报数据',
  icon: 'DatabaseOutlined',
  group: 'business',
  outputHint: '{ ingest, health, ... }（完整日报数据，供 mailReportSend 引用）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const data = await mailReportService.fillBacklog(await mailReportService.collectReport())
    return data as unknown as Record<string, any>
  }
}
