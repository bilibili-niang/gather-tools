/**
 * Share Excel 导入 Controller
 *
 * POST /admin/share/import/excel/preview — 上传 xlsx 同步预览（解析+洗净+查重统计，不写库）
 * POST /admin/share/import/excel         — 上传 xlsx 启动异步导入（jobId + WS 进度）
 * 进度 topic：share:excel-import:{jobId}:progress / :finished（订阅需 admin，见 main.ts authorizeSubscription）
 * 需求：.docs/09-28/Excel导入资源功能需求.md
 */

import { readFile } from 'node:fs/promises'
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import { shareExcelImportService } from '@/service/Share/ShareExcelImportService'

const MAX_FILE_BYTES = 10 * 1024 * 1024

type RequestWithFiles = Context['request'] & {
  files?: { file?: unknown }
}

/** 从 multipart 请求取 file 字段并读出 Buffer（扩展名/大小前置校验） */
async function readUploadBuffer(ctx: Context): Promise<Buffer | string> {
  const request = ctx.request as RequestWithFiles
  const file = request.files?.file as { filepath?: string; originalFilename?: string; filename?: string; size?: number } | undefined
  if (!file?.filepath) return '未接收到文件，请使用字段名 file 上传 .xlsx'
  const name = file.originalFilename || file.filename || ''
  if (!/\.xlsx$/i.test(name)) return '仅支持 .xlsx 文件（请勿直接改后缀，用 Excel 另存为 xlsx）'
  if ((file.size ?? 0) > MAX_FILE_BYTES) return '文件超过 10MB 上限'
  return await readFile(file.filepath)
}

function fileError(ctx: Context, msg: string) {
  ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg, data: null })
}

class ShareExcelImportController {
  @routeConfig({
    method: 'post',
    path: '/admin/share/import/excel/preview',
    summary: 'Excel 导入预览（解析+洗净+查重统计，不写库）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({}).describe('multipart/form-data：字段名 file，.xlsx 文件'))
  @responses(commonResponse({
    data: z.object({
      sheetCount: z.number().describe('sheet 数'),
      totalRows: z.number().describe('非空数据行数'),
      parsed: z.number().describe('洗净后可导入条数'),
      skipped: z.record(z.number()).describe('跳过统计（placeholder/empty/invalidUrl/fileDup/dbExists）'),
      byPlatform: z.record(z.number()).describe('平台分布'),
      bySheet: z.record(z.number()).describe('sheet 分布'),
      byStatus: z.record(z.number()).describe('有效/失效分布'),
      samples: z.array(z.record(z.any())).describe('样例（前 20 条）')
    })
  }))
  async preview(ctx: Context) {
    try {
      const buffer = await readUploadBuffer(ctx)
      if (typeof buffer === 'string') return fileError(ctx, buffer)
      const data = await shareExcelImportService.preview(buffer)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '解析完成', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as { code?: number })?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || 'Excel 解析失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/admin/share/import/excel',
    summary: 'Excel 导入执行（异步任务，进度经 WS 推送）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({}).describe('multipart/form-data：字段名 file，.xlsx 文件'))
  @responses(commonResponse({
    data: z.object({
      jobId: z.string().describe('导入任务 ID（空字符串 = 没有可导入的新记录）'),
      total: z.number().int().describe('本次导入条数'),
      reused: z.boolean().describe('是否复用了正在运行的任务')
    })
  }))
  async trigger(ctx: Context) {
    try {
      const buffer = await readUploadBuffer(ctx)
      if (typeof buffer === 'string') return fileError(ctx, buffer)
      const start = await shareExcelImportService.startImport(buffer, {
        userId: String((ctx as KoaContextWithUser).decode?.id || ''),
        type: 'excel-import',
        label: 'Excel 导入'
      })
      const msg = start.reused
        ? '已有导入任务进行中，已复用该任务'
        : start.jobId
          ? `已开始导入 ${start.total} 条记录`
          : '没有可导入的新记录（全部重复或为空）'
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg, data: start })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: (e as { code?: number })?.code || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || 'Excel 导入失败', data: null })
    }
  }
}

export { ShareExcelImportController }
