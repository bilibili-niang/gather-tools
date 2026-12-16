/**
 * 硬删死链无树资源节点（业务方法节点，2026-10-22 拆分自 dataClean 整节点）：
 * 单一逻辑 = 硬删「确定性失效（linkStatus=2）且无树」的活资源——探测器确定性判死且无展示价值。
 * 输出 { purged }。
 */
import type { NodeExecutor } from '../types'
import { purgeDeadNoTree } from '@/service/DataCleanService'

export const dataCleanPurgeDeadNoTreeNode: NodeExecutor = {
  type: 'dataCleanPurgeDeadNoTree',
  name: '硬删死链无树资源',
  icon: 'RestOutlined',
  group: 'business',
  outputHint: '{ purged }（硬删行数）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const purged = await purgeDeadNoTree()
    return { purged }
  }
}
