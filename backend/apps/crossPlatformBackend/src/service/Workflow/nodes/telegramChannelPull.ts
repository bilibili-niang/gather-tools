/**
 * TG 频道拉取节点（业务方法节点，2026-10-22 拆分自 telegramChannel 整节点）：
 * 薄调用 TelegramChannelService.pullChannels（与 cron job 共用同一实现，零复制）。
 * 输出 { stats: [{ channel, fetched, parsed, created, skipped, cursor }], hadError, totalCreated }。
 */
import type { NodeExecutor } from '../types'
import { pullChannels } from '@/service/TelegramChannelService'

export const telegramChannelPullNode: NodeExecutor = {
  type: 'telegramChannelPull',
  name: 'TG 频道拉取入库',
  icon: 'SendOutlined',
  group: 'business',
  outputHint: '{ stats: [{ channel, fetched, parsed, created, skipped, cursor }], hadError, totalCreated }',
  configSchema: [
    { key: 'channels', label: '频道列表（逗号分隔）', type: 'text', defaultValue: 'Netdisk_Movies,Aliyun_4K_Movies' }
  ],
  async run(ctx) {
    const channels = String(ctx.config.channels || 'Netdisk_Movies,Aliyun_4K_Movies')
      .split(',')
      .map(c => c.trim().replace(/^@/, ''))
      .filter(Boolean)
    const { stats, hadError, totalCreated } = await pullChannels({
      channels,
      jobId: ctx.runId ? `workflow:${ctx.runId}` : 'workflow',
      logPrefix: 'WorkflowTelegramPull'
    })
    return { stats, hadError, totalCreated }
  }
}
