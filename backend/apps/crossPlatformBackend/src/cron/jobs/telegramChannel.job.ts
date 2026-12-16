/**
 * TG 网盘频道抓取任务(telegramChannel,2026-10-11)
 *
 * 定期抓取公开频道的网页版 t.me/s/<username>(无需登录/MTProto/代理——国内直连 t.me
 * 被墙,生产走 CF Worker 反代:TG_MIRROR_BASE 配反代基址,默认 https://t.me 供 dev/代理环境),
 * 解析网盘发布消息(「名称:/阿里:/夸克:/提取码:」结构),增量(游标=cron_config
 * `telegramChannelCursor:<channel>`,每频道最后处理的消息 id)喂入 panCrawl 入库管线
 * persistResource——自带 urlHash 去重 + 验活(码拒自动降级复测)+ 建树/item 管线衔接。
 *
 * 2026-10-22 解耦：抓取实现整体下沉 TelegramChannelService（工作流节点共用），本文件只剩 job 壳。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { pullChannels } from '@/service/TelegramChannelService'

export class TelegramChannelJob extends BaseJob {
  name = 'TG 网盘频道抓取'
  type = 'telegramChannel'
  description =
    '抓取公开频道网页版(t.me/s/)的网盘发布消息,增量解析名称/链接/提取码并入库' +
    '(走 panCrawl persistResource:去重+验活+建树/item 管线衔接)。' +
    '国内直连 t.me 被墙:生产需配 TG_MIRROR_BASE 指向 CF Worker 反代,否则本任务持续失败(不污染数据)'

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        {
          key: 'channels',
          label: '频道 username 列表(逗号分隔,不含 @)',
          type: 'textarea',
          default: 'Netdisk_Movies,Aliyun_4K_Movies',
        },
      ],
    }
  }

  async execute(config: any, context: JobContext): Promise<JobResult> {
    const channels = String(config?.channels || 'Netdisk_Movies,Aliyun_4K_Movies')
      .split(',')
      .map((c: string) => c.trim().replace(/^@/, ''))
      .filter(Boolean)

    const { stats, hadError, totalCreated } = await pullChannels({
      channels,
      jobId: context.jobId,
      logPrefix: 'TelegramChannelJob'
    })

    return {
      success: !hadError && stats.length === channels.length,
      message: hadError
        ? `部分频道失败:${stats.map((s) => `${s.channel}=${s.fetched < 0 ? '失败' : `入库${s.created}`}`).join(',')};本轮入库 ${totalCreated} 条`
        : `全部频道抓取完成,本轮入库 ${totalCreated} 条(${stats.map((s) => `${s.channel}:${s.created}`).join(',')})`,
      data: { stats },
    }
  }
}
