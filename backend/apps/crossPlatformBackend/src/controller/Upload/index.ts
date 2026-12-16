import { Context } from 'koa'
import { body, routeConfig, z } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { uploadService, KoaBodyFile, UploadResult } from '@/service/UploadService'
import { optimizeImageFile, shouldOptimize, QUEUE_THRESHOLD_BYTES, OptimizeResult } from '@/utils/imageOptimize'
import { enqueueImageOptimize } from '@/service/QueueService'
import { getErrorMessage } from '@/types/controller'

/**
 * 文件上传请求类型扩展
 */
type RequestWithFiles = Context['request'] & {
  files?: {
    file?: KoaBodyFile | KoaBodyFile[]
    image?: KoaBodyFile | KoaBodyFile[]
    files?: KoaBodyFile | KoaBodyFile[]
  }
}

/**
 * 上传控制器
 * 只负责：接收请求、调用 Service、返回响应
 */
class UploadController {
  /**
   * 对单个图片上传结果执行压缩并回填尺寸字段（步骤 5/9 消费接线）
   *
   * 规则：mimetype 为 image/* 且体积 ≥ 100KB 才压缩；
   * - 体积 > 2MB：先调 enqueueImageOptimize 走异步队列（true=已入队，后台处理），
   *   返回 false（无 Redis）时回退同步 await optimizeImageFile
   * - 体积 ≤ 2MB：直接同步 await optimizeImageFile
   *
   * 压缩是尽力而为且原地替换：filename/url 不变，仅回填 optimized/beforeSize
   * 可选字段，任何跳过/失败都不影响上传响应。
   */
  private async applyOptimize(target: KoaBodyFile, result: UploadResult): Promise<void> {
    const filepath = (target.filepath || target.path) as string
    const mime = target.mimetype || target.type
    const filesize = target.size || 0
    if (!filepath || !shouldOptimize(mime, filesize)) return
    try {
      if (filesize > QUEUE_THRESHOLD_BYTES) {
        // 大图转异步队列：true=已入队（后台 worker 调 optimizeImageFile），无需同步等待
        const queued = await enqueueImageOptimize(filepath)
        if (queued) return
      }
      // 小图直接同步压缩；大图入队失败（无 Redis）也回退同步执行
      const opt: OptimizeResult = await optimizeImageFile(filepath)
      if (opt.after < opt.before) {
        result.optimized = true
        result.beforeSize = opt.before
      }
    } catch {
      // 双保险：optimizeImageFile 内部已不抛错，这里兜底保证上传链路零影响
    }
  }

  /**
   * 单文件上传（图片优先）
   */
  @routeConfig({
    method: 'post',
    path: '/upload/image',
    summary: '单文件上传（图片优先）',
    tags: ['系统', '上传']
  })
  @body(z.object({}))
  async uploadImage(ctx: Context) {
    try {
      const request = ctx.request as RequestWithFiles
      const files = request.files || {}
      const file: KoaBodyFile | KoaBodyFile[] | undefined = files.file || files.image
      const target: KoaBodyFile | undefined = Array.isArray(file) ? file[0] : file

      if (!target || !(target.filepath || target.path)) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '未接收到文件，请使用字段名 file', data: null })
        return
      }

      const result = uploadService.processSingleFile(target, ctx)
      // 图片压缩接线：image/* 且 ≥100KB 才压缩（原地替换，不影响响应契约）
      await this.applyOptimize(target, result)

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '上传成功',
        data: result
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '上传失败', data: getErrorMessage(e) })
    }
  }

  /**
   * 批量上传文件
   */
  @routeConfig({
    method: 'post',
    path: '/upload/batch',
    summary: '批量上传文件',
    tags: ['系统', '上传']
  })
  async uploadBatch(ctx: Context) {
    try {
      const request = ctx.request as RequestWithFiles
      const files = request.files || {}
      const list: KoaBodyFile | KoaBodyFile[] | undefined = files.files || files.file
      const arr: KoaBodyFile[] = Array.isArray(list) ? list : list ? [list] : []

      const result = uploadService.processBatchFiles(arr, ctx)

      // 图片压缩接线：过滤条件与 processBatchFiles 内部一致，保证 result 与 targets 一一对应
      const targets = arr.filter(f => f && (f.filepath || f.path))
      for (let i = 0; i < targets.length && i < result.length; i++) {
        await this.applyOptimize(targets[i], result[i])
      }

      if (result.length === 0) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '未接收到文件数组，请使用字段名 files', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '批量上传成功', data: result })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '批量上传失败', data: getErrorMessage(e) })
    }
  }

  /**
   * 兼容老路径：单文件上传
   */
  @routeConfig({
    method: 'post',
    path: '/null-cornerstone-system/upload/image',
    summary: '兼容路径：单文件上传',
    tags: ['系统', '兼容']
  })
  async legacyImage(ctx: Context) {
    return this.uploadImage(ctx)
  }

  /**
   * 兼容老路径：批量上传
   */
  @routeConfig({
    method: 'post',
    path: '/null-cornerstone-system/upload/batch',
    summary: '兼容路径：批量上传',
    tags: ['系统', '兼容']
  })
  async legacyBatch(ctx: Context) {
    return this.uploadBatch(ctx)
  }
}

export { UploadController }
