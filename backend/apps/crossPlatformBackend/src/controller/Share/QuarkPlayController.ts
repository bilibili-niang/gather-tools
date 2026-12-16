/**
 * 夸克播放配置 Controller（2026-10-06 设置页入口）
 *
 * GET /api/admin/share/quark-play-config — 读配置状态（cookie 脱敏回显，不回全量）
 * PUT /api/admin/share/quark-play-config — 保存整串 cookie（全量替换）
 */

import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import {
  getQuarkPlayCookieConfig, maskCookie, saveQuarkPlayCookie,
  listMyQuarkFolders, saveQuarkShareFiles
} from '@/service/Share/QuarkPlayService'

const SaveQuarkPlayCookieReq = z.object({
  cookie: z.string().min(1).max(8000).describe('夸克网页版登录 cookie 整串（浏览器 F12 → Network → drive 请求 → Cookie 请求头）')
})

const QuarkSaveReq = z.object({
  shareId: z.string().regex(/^[0-9a-fA-F]{32}$/, 'shareId 格式非法'),
  fids: z.array(z.string().min(1)).min(1).max(50).describe('分享文件树节点 fid 列表（文件或文件夹）'),
  toDirFid: z.string().min(1).describe('目标文件夹 fid（自己网盘内；根目录传 0）')
})

class QuarkPlayController {
  @routeConfig({
    method: 'get',
    path: '/admin/share/quark-play-config',
    summary: '读夸克播放 cookie 配置状态（脱敏回显，不回全量）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      configured: z.boolean(),
      cookiePreview: z.string().describe('脱敏预览（前6...后4 + 字符数）；未配置为空串'),
      updatedAt: z.string().nullable()
    })
  }))
  async show(ctx: Context) {
    try {
      const config = await getQuarkPlayCookieConfig()
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取配置成功',
        data: {
          configured: Boolean(config.cookie),
          cookiePreview: maskCookie(config.cookie),
          updatedAt: config.updatedAt ? new Date(config.updatedAt).toISOString() : null
        }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取配置失败', data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/admin/share/quark-play-config',
    summary: '保存夸克播放登录 cookie（全量替换；浏览器 F12 复制整串）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(SaveQuarkPlayCookieReq)
  @responses(commonResponse({
    data: z.object({
      configured: z.boolean(),
      cookiePreview: z.string()
    })
  }))
  async save(ctx: Context) {
    try {
      const data = ctx.parsed?.body as { cookie: string }
      await saveQuarkPlayCookie(data.cookie)
      const config = await getQuarkPlayCookieConfig()
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '夸克播放 cookie 已保存',
        data: { configured: true, cookiePreview: maskCookie(config.cookie) }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '保存配置失败', data: null })
    }
  }

  /** 目标文件夹浏览（2026-10-14 保存资源弹窗）：列自己网盘指定目录下的文件夹 */
  @routeConfig({
    method: 'get',
    path: '/admin/share/quark-folders',
    summary: '列自己夸克网盘指定目录下的文件夹（目标文件夹浏览器；fid 缺省为根目录）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      folders: z.array(z.object({ fid: z.string(), name: z.string() }))
    })
  }))
  async folders(ctx: Context) {
    try {
      const fid = String(ctx.query.fid || '0')
      const folders = await listMyQuarkFolders(fid)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取文件夹成功', data: { folders } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取文件夹失败', data: null })
    }
  }

  /** 保存资源：把夸克分享的文件树节点（文件或文件夹）转存到自己网盘的指定目录 */
  @routeConfig({
    method: 'post',
    path: '/admin/share/quark-save',
    summary: '转存夸克分享资源到自己网盘指定目录（多选逐条转存，单条失败不中断，结果逐条回传）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(QuarkSaveReq)
  @responses(commonResponse({
    data: z.object({
      results: z.array(z.object({
        fid: z.string(),
        name: z.string(),
        ok: z.boolean(),
        savedFid: z.string().optional(),
        message: z.string().optional()
      }))
    })
  }))
  async saveFiles(ctx: Context) {
    try {
      const { shareId, fids, toDirFid } = ctx.parsed?.body as { shareId: string; fids: string[]; toDirFid: string }
      const results = await saveQuarkShareFiles(shareId, fids, toDirFid)
      const okCount = results.filter(r => r.ok).length
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: `转存完成：成功 ${okCount} 条，失败 ${results.length - okCount} 条`,
        data: { results }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '转存失败', data: null })
    }
  }
}

export { QuarkPlayController }
