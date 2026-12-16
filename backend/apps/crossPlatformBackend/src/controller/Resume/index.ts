import { Context } from 'koa'
import { body, middlewares, ParsedArgs, responses, routeConfig } from 'koa-swagger-decorator'
import { ctxBody, getCurrentUserId, ResponseCode } from '@/utils'
import {
  resumeCreateReq,
  resumeCopyRes,
  resumeDeleteRes,
  resumeDetailRes,
  resumeListRes,
  resumeRenameReq,
  resumeShareToggleReq,
  resumeShareToggleRes,
  resumeUpdateReq,
  resumeUpdateRes
} from './type'
import { jwtMust } from '@/middleware'
import { error as logError } from '@/config/log4j'

import { headerParams, paginationQuery } from '@/controller/common'
import { resumeService, type UpdateResumeData } from '@/service/ResumeService'
import { KoaContextWithUser } from '@/types'
import { normalizePositiveInt as normalizePage } from '@behind/common'

/**
 * 简历控制器
 * 只负责：接收请求、调用 Service、返回响应
 */
class ResumeController {
  /**
   * 创建简历
   */
  @routeConfig({
    method: 'post',
    path: '/resume/create',
    summary: '创建简历',
    tags: ['简历'],
    request: {
      headers: headerParams(),
    }
  })
  @body(resumeCreateReq)
  @middlewares([jwtMust])
  async createResume(ctx: Context, args: ParsedArgs<{ data?: object; img?: string; title?: string; lang?: string }>) {
    try {
      const userId = getCurrentUserId(ctx)
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      // 归属只取 JWT, 请求体白名单 (data/img/title/lang): 防越权写入与字段注入 (2026-11-12)
      const res = await resumeService.create({
        userId,
        data: args.body?.data,
        img: args.body?.img,
        title: args.body?.title,
        lang: args.body?.lang
      })

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '创建成功',
        data: res
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 创建简历失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '创建失败',
        data: null
      })
    }
  }

  /**
   * 获取用户简历列表
   */
  @routeConfig({
    method: 'get',
    path: '/resume/list',
    summary: '获取用户简历列表',
    tags: ['简历'],
    request: {
      headers: headerParams(),
      query: paginationQuery()
    }
  })
  @middlewares([jwtMust])
  @responses(resumeListRes)
  async getResumeList(ctx: Context) {
    try {
      const userId = getCurrentUserId(ctx)
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const { size, page, current } = (ctx as KoaContextWithUser).parsed?.query || { size: 20, page: 1 }
      const pageNum = normalizePage(current || page || 1, 1, 100000)
      const sizeNum = normalizePage(size, 20, 100)
      // keyword/lang 走原生 ctx.query (koa-swagger-decorator parsed.query 只含 swagger 定义的 paginationQuery 字段)
      const kw = typeof ctx.query.keyword === 'string' ? ctx.query.keyword.trim().slice(0, 100) : ''
      const lang = typeof ctx.query.lang === 'string' ? ctx.query.lang.trim() : ''

      const result = await resumeService.getResumeList(userId, pageNum, sizeNum, kw, lang)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取简历列表成功',
        data: result
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 获取简历列表失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '获取简历列表失败',
        data: null
      })
    }
  }

  /**
   * 获取简历详情
   */
  @routeConfig({
    method: 'get',
    path: '/resume/detail/:id',
    summary: '获取简历详情',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @middlewares([jwtMust])
  @responses(resumeDetailRes)
  async getResumeDetail(ctx: Context) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.BAD_REQUEST,
          msg: '缺少简历ID参数',
          data: null
        })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.UNAUTHORIZED,
          msg: '未登录或凭证无效',
          data: null
        })
        return
      }

      const resume = await resumeService.getResumeDetail(id.toString(), userId)

      if (!resume) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或无权访问',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取简历详情成功',
        data: resume
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 获取简历详情失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '获取简历详情失败',
        data: null
      })
    }
  }

  /**
   * 更新简历
   */
  @routeConfig({
    method: 'put',
    path: '/resume/update/:id',
    summary: '更新简历',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @body(resumeUpdateReq)
  @middlewares([jwtMust])
  @responses(resumeUpdateRes)
  async updateResume(ctx: Context, args: ParsedArgs<UpdateResumeData>) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.BAD_REQUEST,
          msg: '缺少简历ID参数',
          data: null
        })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.UNAUTHORIZED,
          msg: '未登录或凭证无效',
          data: null
        })
        return
      }

      const resume = await resumeService.update(id.toString(), userId, args.body)

      if (!resume) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或无权更新',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '更新简历成功',
        data: resume
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 更新简历失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '更新简历失败',
        data: null
      })
    }
  }

  /**
   * 删除简历
   */
  @routeConfig({
    method: 'delete',
    path: '/resume/delete/:id',
    summary: '删除简历',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @middlewares([jwtMust])
  @responses(resumeDeleteRes)
  async deleteResume(ctx: Context) {
    try {
      const id = ctx.params.id

      if (!id) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.BAD_REQUEST,
          msg: '缺少简历ID参数',
          data: null
        })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.UNAUTHORIZED,
          msg: '未登录或凭证无效',
          data: null
        })
        return
      }

      const result = await resumeService.deleteResume(id.toString(), userId)

      if (result === 0) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或无权删除',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '删除简历成功',
        data: null
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 删除简历失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '删除简历失败',
        data: null
      })
    }
  }

  /**
   * 切换公开分享状态（2026-11-12 扩展①公开分享）
   * body 仅收 { isPublic: 0|1 }，归属一律取 JWT
   */
  @routeConfig({
    method: 'patch',
    path: '/resume/share-toggle/:id',
    summary: '切换简历公开分享状态',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @body(resumeShareToggleReq)
  @middlewares([jwtMust])
  @responses(resumeShareToggleRes)
  async shareToggle(ctx: Context, args: ParsedArgs<{ isPublic: 0 | 1 }>) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.BAD_REQUEST,
          msg: '缺少简历ID参数',
          data: null
        })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.UNAUTHORIZED,
          msg: '未登录或凭证无效',
          data: null
        })
        return
      }

      const isPublic = args.body?.isPublic
      if (isPublic !== 0 && isPublic !== 1) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.BAD_REQUEST,
          msg: 'isPublic 仅接受 0 或 1',
          data: null
        })
        return
      }

      const count = await resumeService.togglePublic(id.toString(), userId, isPublic)
      if (count === 0) {
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或无权操作',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: isPublic === 1 ? '已开启公开分享' : '已关闭公开分享',
        data: { isPublic }
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 切换公开状态失败:', error?.message || String(e))
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: '切换公开状态失败',
        data: null
      })
    }
  }

  /**
   * 复制简历（2026-11-12 扩展④列表管理）
   * 服务端深拷贝 data/img，副本命名 "<原标题> 副本"
   */
  @routeConfig({
    method: 'post',
    path: '/resume/copy/:id',
    summary: '复制简历',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @middlewares([jwtMust])
  @responses(resumeCopyRes)
  async copyResume(ctx: Context) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '缺少简历ID参数', data: null })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const copy = await resumeService.copyResume(id.toString(), userId)
      if (!copy) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '简历不存在或无权操作', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '复制成功', data: copy })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 复制简历失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '复制失败', data: null })
    }
  }

  /**
   * 重命名简历（2026-11-12 扩展④列表管理）
   * body 仅收 { title }
   */
  @routeConfig({
    method: 'patch',
    path: '/resume/rename/:id',
    summary: '重命名简历',
    tags: ['简历'],
    request: {
      headers: headerParams()
    }
  })
  @body(resumeRenameReq)
  @middlewares([jwtMust])
  async renameResume(ctx: Context, args: ParsedArgs<{ title: string }>) {
    try {
      const id = ctx.params.id
      if (!id) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '缺少简历ID参数', data: null })
        return
      }

      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const title = (args.body?.title || '').trim()
      if (!title) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '标题不能为空', data: null })
        return
      }

      const count = await resumeService.renameResume(id.toString(), userId, title)
      if (count === 0) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '简历不存在或无权操作', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '重命名成功', data: { title } })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[Resume] 重命名失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '重命名失败', data: null })
    }
  }
}

export { ResumeController }
