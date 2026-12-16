import { body, middlewares, responses, routeConfig } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import {
  CreateTaskReq,
  CreateTaskRes,
  TaskListRes,
  TaskDetailRes,
  TaskProgressRes,
  ResourceListRes
} from './type'

const parseJsonArray = (value: unknown): string[] | null => {
  if (!value) return null
  if (Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(String(value))
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

const serializeTask = (task: any) => {
  const value = typeof task?.toJSON === 'function' ? task.toJSON() : { ...task }
  return {
    ...value,
    keywords: parseJsonArray(value.keywords),
    keywordSources: parseJsonArray(value.keywordSources),
    doubanTags: parseJsonArray(value.doubanTags),
    autoImport: value.autoImport ?? true
  }
}

const serializeTaskPage = (page: any) => ({
  ...page,
  records: (page.records || []).map(serializeTask)
})

class PanCrawlController {
  @routeConfig({
    method: 'post',
    path: '/pan-crawl/task',
    summary: '创建网盘爬取任务',
    tags: ['网盘爬取']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(CreateTaskReq)
  @responses(CreateTaskRes)
  async createTask(ctx: Context) {
    try {
      const userId = ctx.state.user.id
      const data = ctx.parsed?.body as any
      const result = await panCrawlService.createTask(userId, data)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '爬取任务已创建', data: serializeTask(result) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '创建爬取任务失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/task',
    summary: '查询爬取任务列表',
    tags: ['网盘爬取']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(TaskListRes)
  async listTasks(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await panCrawlService.listTasks({
        current: Number(q.current || 1),
        size: Number(q.size || 20),
        status: q.status,
        mode: q.mode,
        keyword: q.keyword
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取爬取任务成功', data: serializeTaskPage(data) })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取爬取任务失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/task/:taskId',
    summary: '查询爬取任务详情',
    tags: ['网盘爬取']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(TaskDetailRes)
  async getTask(ctx: Context) {
    try {
      const { taskId } = ctx.params as any
      const data = await panCrawlService.getTask(taskId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取任务详情成功', data: serializeTask(data) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取任务详情失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/task/:taskId/progress',
    summary: '查询爬取任务进度',
    tags: ['网盘爬取']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(TaskProgressRes)
  async getTaskProgress(ctx: Context) {
    try {
      const { taskId } = ctx.params as any
      const data = await panCrawlService.getTaskProgress(taskId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取任务进度成功', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取任务进度失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/resource',
    summary: '查询爬取结果列表（从 share 表查询 sourceType=crawl 的记录）',
    tags: ['网盘爬取']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(ResourceListRes)
  async listResources(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await panCrawlService.listResources({
        current: Number(q.current || 1),
        size: Number(q.size || 20),
        taskId: q.taskId,
        platform: q.platform,
        source: q.source,
        keyword: q.keyword
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取爬取结果成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取爬取结果失败', data: getErrorMessage(e) })
    }
  }
}

export { PanCrawlController }
