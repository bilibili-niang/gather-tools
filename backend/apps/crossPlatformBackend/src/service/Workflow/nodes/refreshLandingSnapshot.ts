/**
 * 刷新落地页聚合快照节点（2026-12-03 补漏）：
 * 内置 dataClean job（已停用）在 11-20 快照改造时加了本步骤，但生产实际跑的
 * 「数据清理 1:1 复刻」工作流 #19 漏了它，导致 landing_summary_snapshot 恒缺失，
 * /api/share/platforms 每次现场跑 countPlatformGroups 全表扫描 ~8s。
 *
 * 加入工作流 #19（dataCleanCronLogs → ... → purgeDeadNoTree 之后）即可让快照机制生效，
 * 与内置版 dataClean.job.ts 的刷新步骤保持同源（同为 DataCleanService 导出）。
 */
import type { NodeExecutor } from '../types'
import { refreshLandingSnapshot, refreshSitemapSnapshot } from '@/service/DataCleanService'

export const refreshLandingSnapshotNode: NodeExecutor = {
  type: 'refreshLandingSnapshot',
  name: '刷新落地页聚合快照',
  icon: 'ReloadOutlined',
  group: 'business',
  outputHint: '{ refreshed: true }（landing_summary_snapshot + sitemap 快照）',
  configSchema: [],
  async run(ctx) {
    void ctx
    await refreshLandingSnapshot()
    await refreshSitemapSnapshot()
    return { refreshed: true }
  }
}
