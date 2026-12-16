/**
 * Workflow 域 DTO（2026-10-19 S4）
 */
import { z } from 'koa-swagger-decorator'
import { commonResponse, paginationData } from '@/controller/common'

export const DefinitionPayloadReq = z.object({
  name: z.string().min(1).max(100).describe('工作流名称'),
  description: z.string().max(500).optional().describe('描述'),
  nodes: z.array(z.object({
    id: z.string().max(64),
    type: z.string().max(32),
    name: z.string().max(100).optional(),
    position: z.object({ x: z.number(), y: z.number() }),
    config: z.record(z.any())
  })).min(1).describe('画布节点（vue-flow 直存）'),
  edges: z.array(z.object({
    id: z.string().max(64),
    source: z.string().max(64),
    target: z.string().max(64),
    sourceHandle: z.string().max(16).nullable().optional()
  })).describe('画布连线')
})

export const IdBodyReq = z.object({ id: z.number().int().describe('主键 id') })

export const RunReq = z.object({
  definitionId: z.number().int().describe('工作流 id'),
  input: z.record(z.any()).optional().describe('开始节点入参')
})

export const DefinitionListQuery = z.object({
  current: z.coerce.number().int().min(1).optional(),
  size: z.coerce.number().int().min(1).max(100).optional(),
  keyword: z.string().max(100).optional()
})

export const RunListQuery = z.object({
  current: z.coerce.number().int().min(1).optional(),
  size: z.coerce.number().int().min(1).max(100).optional(),
  definitionId: z.coerce.number().int().optional(),
  status: z.string().optional()
})

export const IdQuery = z.object({ id: z.coerce.number().int().describe('主键 id') })
export const RunIdQuery = z.object({ runId: z.coerce.number().int().describe('运行 id') })

const nodeTypeSchema = z.object({
  type: z.string(),
  name: z.string(),
  icon: z.string(),
  group: z.string(),
  outputHint: z.string(),
  configSchema: z.array(z.any())
})

export const NodeTypesRes = commonResponse({ data: z.array(nodeTypeSchema) })
export const DefinitionRes = commonResponse({ data: z.record(z.any()) })
export const DefinitionListRes = commonResponse({
  data: paginationData(z.record(z.any()))
})
export const RunCreatedRes = commonResponse({ data: z.object({ runId: z.number() }) })
export const RunDetailRes = commonResponse({ data: z.record(z.any()) })
export const CancelRes = commonResponse({ data: z.object({ cancelled: z.boolean() }) })

/** 批量真删除运行记录（2026-11-26 运行历史批量清理）：ids 上限与前端 assertBatchLimit 同口径 */
export const BatchDeleteRunsReq = z.object({
  ids: z.array(z.number().int()).min(1).max(500).describe('运行 id 列表（批量上限 500）')
})
export const BatchDeleteRunsRes = commonResponse({
  data: z.object({
    deleted: z.number().int().describe('已删除运行数'),
    stepsDeleted: z.number().int().describe('已删除步骤日志数'),
    skippedRunning: z.number().int().describe('运行中跳过数（先取消再删）')
  })
})

export const TemplatePayloadReq = z.object({
  name: z.string().min(1).max(100),
  subjectTpl: z.string().min(1).max(300),
  bodyTpl: z.string().min(1),
  variables: z.array(z.object({ name: z.string().max(64), description: z.string().max(200).optional() })),
  source: z.enum(['ai', 'manual']).optional()
})

export const TemplateListQuery = z.object({
  current: z.coerce.number().int().min(1).optional(),
  size: z.coerce.number().int().min(1).max(100).optional()
})

export const TemplateListRes = commonResponse({
  data: paginationData(z.record(z.any()))
})
export const TemplateRes = commonResponse({ data: z.record(z.any()) })
