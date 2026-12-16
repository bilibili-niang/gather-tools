/**
 * ShareWork Admin Controller - 作品管理后台（share_work 一行一部作品）
 *
 * 全部 jwtMust + roleMust('admin')。管理视角全量（含隐藏作品），与 C 端公开口径无关。
 * 编辑仅 title/kind/status 白名单，canonicalKey 不可改（身份一致性由重匹配维护）；
 * 写后失效 worksAggregate 缓存，C 端卡片标题/隐藏状态即时收敛。
 *
 * 新 controller 强制用 withController（types/controller.ts），不写 try/catch 样板。
 */
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { BusinessError } from '@/utils'
import { commonResponse } from '@/controller/common'
import {
  workAdminService, isWorkSortField, WORK_SORT_FIELDS, type WorkSortField
} from '@/service/Share/WorkAdminService'
import { ITEM_KINDS, isItemKind } from '@/service/Share/ItemService/admin-helpers'
import { normalizePositiveInt } from '@behind/common'
import { withController } from '@/types/controller'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'

class ShareWorkAdminController {
  /** 作品列表：全量（含隐藏），keyword/kind/status 过滤 + 表头排序 */
  @routeConfig({
    method: 'get',
    path: '/admin/share/works',
    summary: '作品管理列表（分页，含隐藏作品；支持表头排序）',
    tags: ['资源分享-作品管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      records: z.array(z.any()),
      total: z.number(),
      current: z.number(),
      size: z.number()
    })
  }))
  async list(ctx: Context) {
    return withController(
      ctx,
      async () => {
        const q = ctx.query as Record<string, unknown>
        if (q.kind && !isItemKind(String(q.kind))) throw new BusinessError(`kind 非法：${String(q.kind)}`)
        let status: number | undefined
        if (q.status !== undefined && q.status !== '') {
          const n = Number(q.status)
          if (n !== 0 && n !== 1) throw new BusinessError('status 仅支持 0/1')
          status = n
        }
        let sortField: WorkSortField | undefined
        if (q.sortField && q.sortField !== '') {
          if (!isWorkSortField(q.sortField)) {
            throw new BusinessError(`sortField 非法：${String(q.sortField)}，可用：${WORK_SORT_FIELDS.join('/')}`)
          }
          sortField = q.sortField
        }
        const rawOrder = String(q.sortOrder ?? '').toLowerCase()
        const sortOrder: 'asc' | 'desc' | undefined =
          rawOrder === 'asc' || rawOrder === 'desc' ? rawOrder : undefined
        return workAdminService.listAdminWorks({
          keyword: q.keyword ? String(q.keyword) : undefined,
          kind: q.kind as any,
          status,
          sortField,
          sortOrder,
          current: normalizePositiveInt(q.current, 1),
          size: normalizePositiveInt(q.size, 20, 100)
        })
      },
      { msg: '获取作品列表成功', failMsg: '获取作品列表失败' }
    )
  }

  /** 作品详情：作品字段 + 成员条目概要（管理视角含隐藏） */
  @routeConfig({
    method: 'get',
    path: '/admin/share/works/:id',
    summary: '作品详情（含成员条目概要）',
    tags: ['资源分享-作品管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.any() }))
  async detail(ctx: Context) {
    return withController(
      ctx,
      async () => {
        const data = await workAdminService.getAdminWorkDetail(String(ctx.params.id || ''))
        if (!data) throw new BusinessError('作品不存在')
        return data
      },
      { msg: '获取作品详情成功', failMsg: '获取作品详情失败' }
    )
  }

  /** 编辑作品：title/kind/status 白名单；写后失效 C 端作品聚合缓存 */
  @routeConfig({
    method: 'put',
    path: '/admin/share/works/:id',
    summary: '编辑作品（标题/类型/显示状态；canonicalKey 不可编辑）',
    tags: ['资源分享-作品管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    title: z.string().min(1).max(200).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    status: z.coerce.number().int().refine((v) => v === 0 || v === 1, 'status 仅支持 0/1').optional()
  }))
  async update(ctx: Context) {
    return withController(
      ctx,
      async () => {
        const patch = (ctx.parsed?.body ?? {}) as { title?: string; kind?: any; status?: number }
        if (!Object.keys(patch).length) throw new BusinessError('没有可更新的字段')
        const data = await workAdminService.updateAdminWork(String(ctx.params.id || ''), patch)
        if (!data) throw new BusinessError('作品不存在')
        return data
      },
      { msg: '更新作品成功', failMsg: '更新作品失败' }
    )
  }
}

export { ShareWorkAdminController }
