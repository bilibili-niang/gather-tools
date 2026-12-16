/**
 * 黄金行情抓取节点（黄金行情监听 M3，.docs/11-12/黄金行情监听需求.md）
 *
 * 薄封装 GoldService.pullAndSave（业务收敛 service 层，手动 pull 接口同一方法）：
 * 逐源抓取入库（上金所 push2 → M2 补银行口径）+ 阈值判定 + 未通知告警即发邮件。
 * 挂盘中工作流尾部或独立工作流由 workflowTrigger 拉动（触发编排见需求文档 M3 节）。
 */
import type { NodeExecutor } from '../types'
import GoldService from '@/service/Market/GoldService'
import { realtimeEventBus } from '@/realtime/eventBus'
import { createMarketGoldEventKey } from '@/realtime/eventKey'

const goldService = new GoldService()

export const goldPullNode: NodeExecutor = {
  type: 'goldPull',
  name: '黄金行情抓取',
  icon: 'Coins',
  group: 'business',
  outputHint: '{ okCount, failCount, sourceStatus, total, mailed, intradayRows }',
  configSchema: [],
  async run() {
    const result = await goldService.pullAndSave()
    // T1-8：抓取/告警完成页内实时广播（gold 页订阅 market:gold，手动刷新只作兜底）
    try {
      await realtimeEventBus.publish({
        key: createMarketGoldEventKey(),
        data: { total: result.total, mailed: result.mailed, failCount: result.failCount }
      })
    } catch {
      // 实时推送失败不回滚已入库结果
    }
    return { ...result }
  }
}
