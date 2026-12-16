/**
 * Market 域 DTO（市场情报自动化 Workflow，需求 §7 / 附录 C.6）
 * 方向/动作/信心/槽位字面值自 2026-11-19 从 @zandian/contracts 派生（P1 契约化）——
 * zod 从常量派生后与 service 校验共享同一真源，不再双写。
 */
import { z } from 'koa-swagger-decorator'
import { MARKET_DIRECTIONS, OUTLOOK_ACTIONS, CONVICTIONS, MARKET_SLOTS } from '@zandian/contracts'
import { commonResponse, paginationData } from '@/controller/common'

/** 订阅配置整体覆盖（PUT /api/market/subscription） */
export const SubscriptionPutReq = z.object({
  maxAmount: z.number().min(0).max(100000).optional().describe('单笔金额上限（service 层收敛到档位）'),
  mail: z.object({ to: z.array(z.string().max(200)).default([]) }).optional().describe('邮件接收人'),
  sources: z.array(z.string().max(32)).optional().describe('默认源开关清单'),
  primarySource: z.string().max(32).optional().describe('主源 key'),
  directions: z
    .array(
      z.object({
        key: z.enum(MARKET_DIRECTIONS).describe('方向 key（contracts 真源：tech | bond_dividend_lowvol | pan_market）'),
        label: z.string().max(50).optional(),
        benchmark: z.string().max(32).optional().describe('命中基准 secid（缺省用内置映射）'),
        enabled: z.boolean().optional().describe('方向级总开关（缺省 true）'),
        symbols: z
          .array(
            z.object({
              code: z.string().min(1).max(32).describe('标的代码（secid/基金代码/rate 键）'),
              name: z.string().max(100).optional(),
              type: z.string().max(16).optional().describe('etf | fund | stock | rate'),
              watched: z.boolean().default(true).describe('星标关注：进入 LLM 逐标的研判白名单')
            })
          )
          .default([])
          .describe('标的池（§7 定稿对象数组）'),
        quoteSources: z.array(z.record(z.any())).default([]).describe('行情源配置（透传 marketPull sources）'),
        newsSources: z.array(z.record(z.any())).default([]).describe('新闻源配置（透传 newsPull sources）')
      })
    )
    .min(1)
    .describe('方向配置')
})

/** 手动触发（POST /api/market/run） */
export const MarketRunReq = z.object({
  directionKey: z.enum(MARKET_DIRECTIONS).optional().describe('缺省=订阅内全部已配置方向'),
  slot: z.enum(MARKET_SLOTS).optional().describe('缺省：北京 15 点前=am，之后=pm')
})

export const MarketCommonRes = commonResponse()
export const MarketListRes = commonResponse({
  data: paginationData()
})

/** 研判落库入参（saveRunResults；action/conviction 字面值从 contracts 派生，service 侧同源校验） */
export const OutlookInputShape = z.object({
  action: z.enum(OUTLOOK_ACTIONS).describe('研判动作（buy|reduce|hold）'),
  conviction: z.enum(CONVICTIONS).describe('信心分档（high|medium|low）')
})
