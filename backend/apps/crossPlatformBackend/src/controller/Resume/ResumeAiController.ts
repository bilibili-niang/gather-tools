/**
 * ResumeAI Controller
 *
 * Story: ENG-104
 * 来源：.docs/08-21/12-Resume-Share-P1交付包.md §3.4
 * 2026-11-12 扩展②：新增 POST /resume-ai/polish 描述润色
 * 2026-11-19：summary 改公开可见性口径（原 jwtMust 会让分享页访客 401），
 *             并接真 LLM（原 Mock Provider 只做字符串拼接，概要恒为一两行）
 */

import { Context } from 'koa'
import { body, middlewares, routeConfig } from 'koa-swagger-decorator'
import { z } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { headerParams } from '@/controller/common'
import { resumeService } from '@/service/ResumeService'
import { generateResumeSummary } from '@/service/ai'
import { getCurrentUserId } from '@/utils'
import { chat } from '@/service/Llm/llmClient'
import { error as logError } from '@/config/log4j'

/** 润色请求体（白名单：text 必填有实义、fieldType 可选用于 prompt 定制） */
const resumePolishReq = z.object({
  text: z.string().trim().min(1).max(4000),
  fieldType: z.string().trim().max(30).optional()
})

class ResumeAiController {
  @routeConfig({
    method: 'post',
    path: '/resume-ai/summary/:id',
    summary: '生成简历 AI 概要',
    tags: ['简历', 'AI'],
    description: '免鉴权，仅 isPublic=1 可生成（与 /resume/view/:id 同口径，防枚举）'
  })
  async summary(ctx: Context) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '参数错误', data: null })
        return
      }

      // 公开可见性校验：分享页访客无 token，不能走 jwtMust + 归属查询
      const resume = await resumeService.findPublicById(id.toString())
      if (!resume) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '简历不存在或未公开', data: null })
        return
      }

      const summary = await generateResumeSummary({
        id: String(resume.id),
        updatedAt: resume.updatedAt,
        title: String(resume.title || ''),
        data: typeof resume.data === 'string' ? resume.data : JSON.stringify(resume.data || {})
      })

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '生成成功', data: { summary } })
    } catch (e: unknown) {
      const err = e as { message?: string }
      logError('[ResumeAI] 概要生成失败:', err?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: err.message || '生成失败', data: null })
    }
  }

  /**
   * 描述字段 AI 润色（2026-11-12 扩展②）
   * 走 glm 通道（AI_REVIEW_GLM_KEY 同源），无状态不落库——原文在前端，返回即替换。
   */
  @routeConfig({
    method: 'post',
    path: '/resume-ai/polish',
    summary: '简历描述字段 AI 润色',
    tags: ['简历', 'AI'],
    request: { headers: headerParams() }
  })
  @body(resumePolishReq)
  @middlewares([jwtMust])
  async polish(ctx: Context, args: { body?: { text: string; fieldType?: string } }) {
    try {
      const userId = getCurrentUserId(ctx)
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const text = (args.body?.text || '').trim()
      if (!text) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '润色内容不能为空', data: null })
        return
      }

      const fieldType = args.body?.fieldType || '描述'
      const fieldLabelMap: Record<string, string> = {
        work: '工作经历描述',
        project: '项目经历描述',
        education: '教育经历描述',
        award: '获奖描述',
        summary: '个人总结'
      }
      const fieldLabel = fieldLabelMap[fieldType] || '简历描述'

      const result = await chat({
        provider: 'glm',
        system: '你是专业的简历顾问。把用户给出的简历描述润色得更专业、更有说服力：量化成果、突出个人贡献、使用简洁有力的书面语。保持事实不变，不编造经历。直接返回润色后的文本，不要任何解释、前后缀或 Markdown 代码块包裹。',
        user: `以下是简历中的${fieldLabel}，请润色（保持条目式 "- " 前缀结构不变，每行一条）：\n${text}`,
        maxTokens: 4096
      })

      const polished = result.text.trim()
      if (!polished) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: 'AI 未返回内容', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '润色成功', data: { text: polished } })
    } catch (e: unknown) {
      const err = e as { message?: string }
      logError('[ResumeAI] 润色失败:', err?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: err.message || '润色失败', data: null })
    }
  }
}

export { ResumeAiController }
export const resumeAiController = new ResumeAiController()