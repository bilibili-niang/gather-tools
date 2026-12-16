/**
 * 建树队列计数节点（业务方法节点，2026-10-22 拆分自 treeRefresh 整节点）：
 * 单一逻辑 = 查指定队列余量（noFid=有树缺 fid 夸克资源 / noTree=从未建树）。
 * 与 condition 节点组合表达 treeRefreshJob 的三级优先级互斥。输出 { remaining }。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import ShareRepository from '@/repository/ShareRepository'

const shareRepo = new ShareRepository()

export const treeQueueCountNode: NodeExecutor = {
  type: 'treeQueueCount',
  name: '建树队列计数',
  icon: 'CalculatorOutlined',
  group: 'business',
  outputHint: '{ remaining }（该口径待处理余量）',
  configSchema: [
    {
      key: 'scope',
      label: '队列口径',
      type: 'select',
      required: true,
      defaultValue: 'noFid',
      options: [
        { label: 'noFid（有树缺 fid 夸克资源）', value: 'noFid' },
        { label: 'noTree（从未建树）', value: 'noTree' }
      ]
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['scope'])
    const remaining =
      ctx.config.scope === 'noFid' ? await shareRepo.countNoFidRows('QUARK') : await shareRepo.countNoTreeRows()
    return { remaining }
  }
}
