import { Context } from 'koa'
import { ParsedArgs, responses, routeConfig } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { resumeService } from '@/service/ResumeService'
import {
  IResumePublicListQuery,
  resumePublicDetailRes,
  resumePublicListQuery,
  resumePublicListRes,
  resumeViewRes
} from './type'

/**
 * 公开简历 Controller（不需要鉴权）
 *
 * ⚠️ 仅供 SSG（Static Site Generation）钩子在 build 阶段使用
 *
 * 安全策略：
 *   1. RESUME_PUBLIC_V2_ENABLED !== 'true' 时一律返 503（默认 false）
 *   2. Repository 已按 isPublic=1 过滤（schema 已含 isPublic 字段，2026-11-12 更新）
 *   3. 生产环境严禁打开 RESUME_PUBLIC_V2_ENABLED 开关
 *
 * 详细风险与启用步骤见同目录 PUBLIC_API_README.md
 */
class ResumePublicController {
  /**
   * 公开简历列表（SSG 用）
   */
  @routeConfig({
    method: 'get',
    path: '/resume/public-list',
    summary: '公开简历列表（SSG 用）',
    tags: ['简历', '公开'],
    description:
      '⚠️ 仅 SSG 钩子在 build 阶段调用。需要 env RESUME_PUBLIC_V2_ENABLED=true。已按 isPublic=1 过滤，但当前无 API 可置 1，详见 PUBLIC_API_README.md',
    request: {
      query: resumePublicListQuery
    }
  })
  @responses(resumePublicListRes)
  async getPublicList(ctx: Context, args: ParsedArgs<IResumePublicListQuery>) {
    // 守卫：env 开关未启用时返 503（防止误启用导致全平台简历泄露）
    if (process.env.RESUME_PUBLIC_V2_ENABLED !== 'true') {
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.SERVICE_UNAVAILABLE,
        msg: '公开接口未启用。需 RESUME_PUBLIC_V2_ENABLED=true 且 resume 表加 isPublic 字段',
        data: null
      })
      return
    }

    try {
      const list = await resumeService.findPublicList(args.query.limit)
      // SSG 单次拉全量，分页元信息按单页补全（records/total/current/size/pages 缺一不可）
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询成功',
        data: {
          records: list,
          total: list.length,
          current: 1,
          size: list.length,
          pages: 1
        }
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '查询失败',
        data: null
      })
    }
  }

  /**
   * 公开简历详情（SSG 用）
   *
   * 注：v1.0 预留接口，SSG 钩子实际走列表即可生成详情（puppeteer 通过 SPA 路由拉完整数据）
   */
  @routeConfig({
    method: 'get',
    path: '/resume/public-detail/:id',
    summary: '公开简历详情（SSG 用）',
    tags: ['简历', '公开'],
    description: '⚠️ 同 /resume/public-list 的开关与风险说明，详见 PUBLIC_API_README.md'
  })
  @responses(resumePublicDetailRes)
  async getPublicDetail(ctx: Context) {
    // 守卫：env 开关未启用时返 503
    if (process.env.RESUME_PUBLIC_V2_ENABLED !== 'true') {
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.SERVICE_UNAVAILABLE,
        msg: '公开接口未启用',
        data: null
      })
      return
    }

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

      const resume = await resumeService.findPublicById(id.toString())
      if (!resume) {
        // 不区分 "不存在" 与 "未公开"，统一 404，避免攻击者通过枚举 ID 判断哪些 ID 存在
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或未公开',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询成功',
        data: resume
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '查询失败',
        data: null
      })
    }
  }

  /**
   * 公开查看简历（2026-11-12 扩展①公开分享）
   *
   * 与 SSG 接口不同：
   *   1. 不受 RESUME_PUBLIC_V2_ENABLED 开关限制——可见性由用户自己的 isPublic 开关逐条控制
   *   2. 仅 isPublic=1 可见，其余统一 404（防枚举）
   *   3. 命中后 viewCount 原子自增
   */
  @routeConfig({
    method: 'get',
    path: '/resume/view/:id',
    summary: '公开查看简历（分享页用）',
    tags: ['简历', '公开'],
    description: '免鉴权。仅 isPublic=1 的简历可见（其余统一 404 防枚举），命中后浏览量自增'
  })
  @responses(resumeViewRes)
  async viewPublic(ctx: Context) {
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

      const resume = await resumeService.viewPublic(id.toString())
      if (!resume) {
        // 不区分 "不存在" 与 "未公开"，统一 404，避免枚举探测
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.NOT_FOUND,
          msg: '简历不存在或未公开',
          data: null
        })
        return
      }

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询成功',
        data: resume
      })
    } catch (err: unknown) {
      const error = err as { message?: string }
      ctx.body = ctxBody({
        success: false,
        code: ResponseCode.INTERNAL_ERROR,
        msg: error.message || '查询失败',
        data: null
      })
    }
  }
}

export { ResumePublicController }