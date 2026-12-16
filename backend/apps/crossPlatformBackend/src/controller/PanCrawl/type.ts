import { z } from 'koa-swagger-decorator'
import { commonResponse } from '@/controller/common'
import { PAN_CRAWL_MAX_PAGE_LIMIT } from '@/service/PanCrawl/constants'

/**
 * 网盘爬取模块 DTO 定义
 *
 * 涵盖：
 * - POST /pan-crawl/task                创建爬取任务
 * - GET  /pan-crawl/task                查询任务列表
 * - GET  /pan-crawl/task/:taskId        查询任务详情
 * - GET  /pan-crawl/task/:taskId/progress  查询任务进度
 * - GET  /pan-crawl/resource            查询爬取结果列表
 * - GET  /pan-crawl/resource/:resourceId  查询资源详情
 */

// ===== Request Schemas =====

/**
 * 创建爬取任务请求 Body
 */
export const CreateTaskReq = z.object({
  mode: z.enum(['auto', 'manual']).describe('爬取模式：auto=自动获取关键词，manual=手动指定关键词'),
  keywords: z.array(z.string()).optional().describe('关键词列表（manual 模式必填，多个关键词用数组传入）'),
  pageLimit: z.coerce.number().int().min(1).max(PAN_CRAWL_MAX_PAGE_LIMIT).optional().describe(`每个关键词的最大爬取页数（1~${PAN_CRAWL_MAX_PAGE_LIMIT}，不传默认 20）`),
  searchSuffix: z.string().optional().describe('搜索后缀，追加到每个关键词之后（如 "4K 夸克网盘 百度网盘"）'),
  remark: z.string().max(200).optional().describe('任务备注'),
  // 2026-08-28 step1：auto 模式扩展配置
  keywordSources: z.array(z.enum(['douban', 'maoyan'])).optional().describe('关键词来源（默认 ["douban","maoyan"]）'),
  doubanTags: z.array(z.enum(['热门', '高分', '电视剧', '综艺'])).optional().describe('豆瓣标签轮换池（默认 ["热门"]）'),
  // 2026-09-09 传参简化：keywordLimit/enableAutoKeyword/providerId/cooldownDays/autoImport 已从接口摘除——
  // keywordLimit 写死 PAN_CRAWL_KEYWORD_LIMIT=20；cooldownDays 写死 PAN_CRAWL_COOLDOWN_DAYS=10；
  // providerId 恒走默认 provider（cron_config.pan_crawl_default_provider，管理端可切）；爬取数据始终入库；enableAutoKeyword 本为零消费死参数
  // 2026-09-29 分类体系退役：categoryId 入参同步摘除
})

/**
 * 任务列表查询 Query
 */
export const TaskListQuery = z.object({
  current: z.coerce.number().int().min(1).default(1).describe('当前页码'),
  size: z.coerce.number().int().min(1).max(100).default(20).describe('每页条数'),
  status: z.enum(['pending', 'running', 'success', 'failed', 'canceled']).optional().describe('按任务状态筛选'),
  mode: z.enum(['auto', 'manual']).optional().describe('按爬取模式筛选'),
  keyword: z.string().optional().describe('按关键词模糊搜索')
})

/**
 * 资源列表查询 Query
 */
export const ResourceListQuery = z.object({
  current: z.coerce.number().int().min(1).default(1).describe('当前页码'),
  size: z.coerce.number().int().min(1).max(100).default(20).describe('每页条数'),
  keyword: z.string().optional().describe('按影片名或搜索词模糊搜索'),
  platform: z.string().optional().describe('按网盘平台筛选（如 quark/baidu/aliyun）'),
  source: z.string().optional().describe('按来源筛选（search_url/search_text）'),
  taskId: z.string().optional().describe('按任务 ID 筛选')
})

// ===== Response Schemas =====

/**
 * 单条任务信息
 */
const TaskItem = z.object({
  id: z.string().describe('任务 ID'),
  mode: z.enum(['auto', 'manual']).describe('爬取模式'),
  status: z.enum(['pending', 'running', 'success', 'failed', 'canceled']).describe('任务状态'),
  keywordLimit: z.number().int().nullable().describe('关键词数量上限'),
  pageLimit: z.number().int().nullable().describe('每关键词最大爬取页数'),
  searchSuffix: z.string().nullable().describe('搜索后缀'),
  keywords: z.array(z.string()).nullable().describe('关键词列表'),
  totalKeywords: z.number().int().describe('总关键词数'),
  processedKeywords: z.number().int().describe('已处理关键词数'),
  successCount: z.number().int().describe('搜索成功次数'),
  failCount: z.number().int().describe('搜索失败次数'),
  panLinkCount: z.number().int().describe('已发现的网盘链接数（兼容别名 = extractedCount）'),
  extractedCount: z.number().int().describe('提取链接数（含被去重跳过的）'),
  importedCount: z.number().int().describe('新入库数'),
  duplicateCount: z.number().int().describe('去重跳过数（应用层去重 + 唯一索引冲突）'),
  providerId: z.string().nullable().describe('使用的搜索提供者 ID'),
  keywordSources: z.array(z.string()).nullable().describe('关键词来源'),
  doubanTags: z.array(z.string()).nullable().describe('豆瓣标签轮换池'),
  cooldownDays: z.number().int().nullable().describe('冷却天数'),
  autoImport: z.boolean().describe('是否自动导入（当前纯爬取管线始终直接入库）'),
  remark: z.string().nullable().describe('任务备注'),
  errorMessage: z.string().nullable().describe('错误信息（失败时有值）'),
  createdBy: z.string().describe('创建者用户 ID'),
  finishedAt: z.string().nullable().describe('完成时间（ISO 字符串）'),
  createdAt: z.string().describe('创建时间（ISO 字符串）'),
  updatedAt: z.string().describe('更新时间（ISO 字符串）')
})

/**
 * 单条爬取资源信息（从 share 表查询）
 */
const ResourceItem = z.object({
  id: z.string().describe('资源 ID'),
  taskId: z.string().nullable().describe('所属任务 ID'),
  title: z.string().describe('资源标题'),
  url: z.string().describe('网盘分享链接'),
  platform: z.string().describe('网盘平台（quark/baidu/aliyun/115/other）'),
  source: z.string().nullable().describe('来源：search_url=搜索结果链接，search_text=搜索结果文本提取'),
  searchQuery: z.string().nullable().describe('触发该结果的搜索关键词'),
  sourceType: z.string().describe('资源来源类型：manual=手动添加，crawl=自动爬取'),
  status: z.string().describe('状态：online/offline'),
  createdAt: z.string().describe('创建时间（ISO 字符串）'),
  updatedAt: z.string().describe('更新时间（ISO 字符串）')
})

/**
 * 创建任务响应
 */
export const CreateTaskRes = commonResponse({
  data: TaskItem
})

/**
 * 任务列表响应（分页）
 */
export const TaskListRes = commonResponse({
  data: z.object({
    records: z.array(TaskItem).describe('任务列表'),
    total: z.number().int().describe('总条数'),
    current: z.number().int().describe('当前页'),
    size: z.number().int().describe('每页条数')
  })
})

/**
 * 任务详情响应
 */
export const TaskDetailRes = commonResponse({
  data: TaskItem
})

/**
 * 任务进度响应
 */
export const TaskProgressRes = commonResponse({
  data: z.object({
    taskId: z.string().describe('任务 ID'),
    status: z.enum(['pending', 'running', 'success', 'failed', 'canceled']).describe('当前状态'),
    totalKeywords: z.number().int().describe('总关键词数'),
    processedKeywords: z.number().int().describe('已处理关键词数'),
    successCount: z.number().int().describe('搜索成功次数'),
    failCount: z.number().int().describe('搜索失败次数'),
    panLinkCount: z.number().int().describe('已发现的网盘链接数（兼容别名 = extractedCount）'),
    extractedCount: z.number().int().describe('提取链接数'),
    importedCount: z.number().int().describe('新入库数'),
    duplicateCount: z.number().int().describe('去重跳过数'),
    updatedAt: z.string().describe('最后更新时间（ISO 字符串）')
  })
})

/**
 * 资源列表响应（分页）
 */
export const ResourceListRes = commonResponse({
  data: z.object({
    records: z.array(ResourceItem).describe('资源列表'),
    total: z.number().int().describe('总条数'),
    current: z.number().int().describe('当前页'),
    size: z.number().int().describe('每页条数')
  })
})

// ===== TypeScript 类型推断 =====

export type ICreateTaskReq = z.infer<typeof CreateTaskReq>
export type ITaskListQuery = z.infer<typeof TaskListQuery>
export type IResourceListQuery = z.infer<typeof ResourceListQuery>
export type ITaskItem = z.infer<typeof TaskItem>
export type IResourceItem = z.infer<typeof ResourceItem>
