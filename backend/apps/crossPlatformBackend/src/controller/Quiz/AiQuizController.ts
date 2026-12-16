/**
 * AiQuiz Controller - AI 个性/人物分析出题答题（2026-10-27）
 * 需求：.docs/10-27/AI个性人物分析出题答题功能需求.md
 *
 * 公开：start/next/answer/analyze/detail（匿名 + ownerToken 归属校验 + IP 限频，限频在 Service 层）
 * 管理：list/detail（jwtMust + roleMust('admin')）
 */
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse, paginationQuery } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import { aiQuizService, BusinessError, QUIZ_THEMES, QUIZ_QUESTION_COUNT } from '@/service/AiQuiz'

const OWNER_TOKEN_HEADER = 'x-quiz-token'
const ID32_RE = /^[0-9a-fA-F]{32}$/

/** 匿名侧统一异常映射：限频/不存在/业务错误按 statusCode 透传 */
const httpStatusOf = (e: unknown): number => {
  const code = (e as BusinessError)?.statusCode
  return typeof code === 'number' && code >= 400 && code < 600 ? code : 400
}

class AiQuizController {
  @routeConfig({
    method: 'post',
    path: '/ai-quiz/start',
    summary: '创建答题会话（匿名，IP 限频）',
    tags: ['AI答题']
  })
  @body(z.object({
    theme: z.string().describe('主题 key：persona/character/love'),
    nickname: z.string().max(32).optional().describe('可选昵称')
  }))
  @responses(commonResponse({ data: z.any() }))
  async start(ctx: Context) {
    try {
      const { theme, nickname } = ctx.parsed?.body as { theme: string; nickname?: string }
      const data = await aiQuizService.start(theme, nickname, ctx.ip)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '会话已创建', data })
    } catch (e: unknown) {
      ctx.status = httpStatusOf(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '创建会话失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/ai-quiz/:id/answers',
    summary: '批量提交整卷答案（一次性全部作答；finished=true）',
    tags: ['AI答题']
  })
  @body(z.object({
    answers: z.array(z.object({
      index: z.number().int().min(0),
      choice: z.number().int().min(0).max(3)
    }))
  }))
  @responses(commonResponse({ data: z.any() }))
  async answerAll(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      const ownerToken = String(ctx.headers[OWNER_TOKEN_HEADER] || '')
      const { answers } = ctx.parsed?.body as { answers: Array<{ index: number; choice: number }> }
      const data = await aiQuizService.answerAll(id, ownerToken, answers)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '答案已提交', data })
    } catch (e: unknown) {
      ctx.status = httpStatusOf(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '提交失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/ai-quiz/:id/analyze',
    summary: '触发 AI 分析（需答完；LLM 耗时 5~20s；限频）',
    tags: ['AI答题']
  })
  @responses(commonResponse({ data: z.any() }))
  async analyze(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      const ownerToken = String(ctx.headers[OWNER_TOKEN_HEADER] || '')
      const data = await aiQuizService.analyze(id, ownerToken, ctx.ip)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '分析完成', data })
    } catch (e: unknown) {
      ctx.status = httpStatusOf(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '分析失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/ai-quiz/list',
    summary: '答题记录列表（后台分页，主题/状态筛选）',
    tags: ['AI答题', '管理'],
    request: { query: paginationQuery() }
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.any() }))
  async list(ctx: Context) {
    try {
      const { size, page, current } = ctx.parsed.query as any
      const q = ctx.query as any
      const data = await aiQuizService.adminList({
        current: Number(current || page || 1),
        size: Number(size || 20),
        theme: q.theme || undefined,
        status: q.status || undefined
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取列表失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/ai-quiz/detail/:id',
    summary: '答题记录完整详情（后台：题目/答案/分析全文）',
    tags: ['AI答题', '管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.any() }))
  async adminDetail(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('记录不存在', 404)
      const data = await aiQuizService.adminDetail(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取详情成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取详情失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/ai-quiz/:id',
    summary: '会话详情（刷新恢复；需 x-quiz-token 归属校验）',
    tags: ['AI答题']
  })
  @responses(commonResponse({ data: z.any() }))
  async detail(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      const ownerToken = String(ctx.headers[OWNER_TOKEN_HEADER] || '')
      const data = await aiQuizService.detail(id, ownerToken)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取成功', data })
    } catch (e: unknown) {
      ctx.status = httpStatusOf(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取失败', data: null })
    }
  }
}

export { AiQuizController, QUIZ_THEMES, QUIZ_QUESTION_COUNT }
