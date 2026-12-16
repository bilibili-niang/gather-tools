import { z } from 'koa-swagger-decorator'
import { commonResponse } from '@/controller/common'

/**
 * SEO 模块 DTO 定义
 *
 * 涵盖：
 * - /seo/cron-trigger  GET  （Vercel Cron 入口，X-Secret 鉴权）
 * - /seo/push          POST （管理后台手动触发，可选鉴权）
 * - /seo/log           GET  （推送日志列表分页）
 * - /seo/url-list      POST （添加待推送 URL）
 *
 * 响应类型全部使用 Zod schema + commonResponse 工厂（参考 backend-swagger-doc skill），
 * Zod schema 同时用作 Request 验证和 Swagger 文档生成。
 */

// ===== Request Schemas =====

/**
 * Cron 触发请求 Query
 * - type: 推送引擎类型，all 表示全部引擎全推
 */
export const CronTriggerQuery = z.object({
  type: z
    .enum(['all', 'bing', 'indexnow', 'yandex', 'baidu'])
    .default('all')
    .describe('推送类型：all=全部，bing/indexnow/yandex/baidu=单引擎')
})

/**
 * 手动推送请求 Body
 * - engines: 要推送的引擎子集；缺省则推全部引擎
 */
export const ManualPushReq = z.object({
  engines: z
    .array(z.enum(['bing', 'indexnow', 'yandex', 'baidu']))
    .optional()
    .describe('要推送的引擎子集；缺省则推全部')
})

/**
 * 推送日志列表 Query
 * - current: 当前页（>=1，默认 1）
 * - size: 每页条数（1-100，默认 20）
 * - engine: 按引擎筛选（可选）
 * - triggerType: 按触发类型筛选（可选）
 */
export const PushLogListQuery = z.object({
  current: z.coerce.number().default(1).transform((v) => Math.max(1, v)),
  size: z.coerce.number().default(20).transform((v) => Math.min(100, Math.max(1, v))),
  engine: z.enum(['bing', 'indexnow', 'yandex', 'baidu']).optional(),
  triggerType: z.enum(['cron', 'manual', 'content_change']).optional()
})

/**
 * 创建待推送 URL 请求 Body
 * - url: 完整 URL，必须是合法 URL
 * - type: static 静态页 / dynamic 动态页
 * - source: 来源标识（hardcoded/system_page/resume_public/template_public）
 */
export const CreateUrlReq = z.object({
  url: z.string().url('URL 格式不正确').describe('待推送的完整 URL'),
  type: z.enum(['static', 'dynamic']).default('dynamic').describe('URL 类型：静态/动态'),
  source: z
    .string()
    .min(1)
    .max(50)
    .describe('来源：hardcoded/system_page/resume_public/template_public')
})

/**
 * 更新待推送 URL 请求 Body
 * 全部字段可选（更新走部分字段语义）
 */
export const UpdateUrlReq = z.object({
  url: z.string().url().optional().describe('新的 URL'),
  type: z.enum(['static', 'dynamic']).optional().describe('新的 URL 类型'),
  source: z.string().min(1).max(50).optional().describe('新的来源标识'),
  isActive: z.boolean().optional().describe('是否启用：true 启用 / false 停用')
})

// ===== Response Schemas（Zod + commonResponse 工厂） =====

/**
 * 单个引擎推送结果
 */
const EnginePushResult = z.object({
  engine: z.string().describe('引擎标识'),
  ok: z.number().int().describe('成功数'),
  fail: z.number().int().describe('失败数'),
  durationMs: z.number().int().describe('该引擎耗时（毫秒）'),
  error: z.string().optional().nullable().describe('错误信息（无错则为 null）')
})

/**
 * Cron 触发响应
 * data.totalUrls / data.engines[] / data.durationMs
 */
export const CronTriggerRes = commonResponse({
  data: z.object({
    totalUrls: z.number().int().describe('本次推送的总 URL 数'),
    engines: z.array(EnginePushResult).describe('各引擎推送结果'),
    durationMs: z.number().int().describe('本次推送总耗时（毫秒）')
  })
})

/**
 * 推送日志列表项
 */
const PushLogItem = z.object({
  id: z.number().int(),
  triggerType: z.string().describe('触发类型：cron/manual/content_change'),
  engine: z.string().describe('引擎标识'),
  urlCount: z.number().int().describe('推送 URL 总数'),
  successCount: z.number().int().describe('成功数'),
  failCount: z.number().int().describe('失败数'),
  errorMsg: z.string().optional().nullable().describe('错误信息'),
  durationMs: z.number().int().describe('耗时（毫秒）'),
  createdAt: z.string().describe('创建时间（ISO 字符串）')
})

/**
 * 推送日志列表响应（分页）
 * data.records[] / data.total / data.current / data.size
 */
export const PushLogListRes = commonResponse({
  data: z.object({
    records: z.array(PushLogItem).describe('日志列表'),
    total: z.number().int().describe('总条数'),
    current: z.number().int().describe('当前页'),
    size: z.number().int().describe('每页条数')
  })
})

// ===== TypeScript 类型推断 =====

export type ICronTriggerQuery = z.infer<typeof CronTriggerQuery>
export type IManualPushReq = z.infer<typeof ManualPushReq>
export type IPushLogListQuery = z.infer<typeof PushLogListQuery>
export type ICreateUrlReq = z.infer<typeof CreateUrlReq>
export type IUpdateUrlReq = z.infer<typeof UpdateUrlReq>
export type ICronTriggerRes = z.infer<typeof CronTriggerRes>
export type IPushLogListRes = z.infer<typeof PushLogListRes>