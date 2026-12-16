import { Context } from 'koa'
import { routeConfig, middlewares, body, z } from 'koa-swagger-decorator'
import { PERMISSION_CODES } from '@zandian/contracts'
import { roleService } from '@/service/PermissionService'
import { permissionRepository } from '@/repository/PermissionRepository'
import { successResponse, errorResponse, ctxBody, formatError, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { permMust } from '@/middleware/permission'
import { normalizePositiveInt } from '@behind/common'

/** 权限管理码（真源自 2026-11-19 迁入 contracts PERMISSION_CODES；本身作为权限点入树，module=permission） */
const PERMISSION_MANAGE = PERMISSION_CODES.PERMISSION_MANAGE

/**
 * 权限 Controller（权限体系重建 2026-11-18，.docs/11-18/权限体系重建需求文档.md §5.4）
 *
 * 双轨共存：/permission/current（jwtMust，登录即可）向后兼容扩展；
 * 配置端五接口统一 [jwtMust, permMust('permission:manage')]。
 */
class PermissionController {
  /**
   * 获取当前用户角色 + 权限码（扩展返回，roles 字段保留向后兼容）
   */
  @routeConfig({
    method: 'get',
    path: '/permission/current',
    summary: '获取当前用户角色与权限码',
    tags: ['权限管理'],
    description: '返回 { roles, permissions, isSuperAdmin }；permissions 为权限码并集（admin 超管前端短路）'
  })
  @middlewares([jwtMust])
  async getCurrentPermissions(ctx: Context) {
    try {
      const userId = ctx.state.user?.id
      if (!userId) {
        ctx.body = errorResponse('未登录', ResponseCode.UNAUTHORIZED)
        return
      }

      const [roles, isSuperAdmin] = await Promise.all([
        roleService.getUserRoleNames(String(userId)),
        roleService.isSuperAdmin(String(userId))
      ])
      // admin 超管前端 hasPermission 恒 true，无需下发全量码
      const permissions = isSuperAdmin ? [] : await roleService.getUserPermissionCodes(String(userId))
      ctx.body = successResponse({ roles, permissions, isSuperAdmin })
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 完整权限树（配置端）
   */
  @routeConfig({
    method: 'get',
    path: '/permission/tree',
    summary: '获取完整权限树',
    tags: ['权限管理'],
    description: 'module → type 分组 → 叶子；只含启用权限点，action 叶子带 apiBound 标注'
  })
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async getPermissionTree(ctx: Context) {
    try {
      const tree = await roleService.getPermissionTree()
      ctx.body = successResponse(tree)
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 角色已授权 permissionId 集合
   */
  @routeConfig({
    method: 'get',
    path: '/permission/role/:roleId',
    summary: '获取角色已授权权限点',
    tags: ['权限管理'],
    description: '返回该角色的 permissionId 集合（配置端回显）'
  })
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async getRolePermissions(ctx: Context) {
    try {
      const roleId = ctx.params?.roleId
      if (!roleId) {
        ctx.body = errorResponse('缺少 roleId', ResponseCode.BAD_REQUEST)
        return
      }
      const permissionIds = await roleService.getRolePermissionIds(String(roleId))
      ctx.body = successResponse({ permissionIds })
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 角色授权保存（事务全量替换 + action/section → 同域 page 依赖补齐）
   */
  @routeConfig({
    method: 'put',
    path: '/permission/role/:roleId',
    summary: '保存角色权限授权',
    tags: ['权限管理'],
    description: '只提交叶子 permissionId；父级分组不入库；依赖补齐由后端完成'
  })
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async putRolePermissions(ctx: Context) {
    try {
      const roleId = ctx.params?.roleId
      if (!roleId) {
        ctx.body = errorResponse('缺少 roleId', ResponseCode.BAD_REQUEST)
        return
      }
      const body = (ctx.request.body || {}) as { permissionIds?: unknown }
      const permissionIds = Array.isArray(body.permissionIds)
        ? body.permissionIds.filter((v): v is string => typeof v === 'string')
        : null
      if (permissionIds === null) {
        ctx.body = errorResponse('permissionIds 必须为字符串数组', ResponseCode.BAD_REQUEST)
        return
      }
      await roleService.assignPermissionsToRole(String(roleId), permissionIds)
      ctx.body = successResponse(null, '角色授权保存成功')
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 前端 manifest 幂等同步
   */
  @routeConfig({
    method: 'post',
    path: '/permission/sync-frontend',
    summary: '同步前端权限清单',
    tags: ['权限管理'],
    description: '幂等 upsert permission-manifest.json（pages/sections/actions → type 1/2/3，source=auto）'
  })
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async syncFrontend(ctx: Context) {
    try {
      const manifest = (ctx.request.body || {}) as Record<string, unknown>
      const result = await roleService.syncFrontendManifest(manifest as any)
      ctx.body = successResponse(result, `同步完成：新建 ${result.created}，纠正 ${result.updated}`)
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 权限点分页列表（运维排查：查码 / source / 停用定位）
   */
  @routeConfig({
    method: 'get',
    path: '/permission/list',
    summary: '权限点分页列表',
    tags: ['权限管理'],
    description: '含停用权限点；按 module/type/status/code 筛选',
    request: {
      query: z.object({
        size: z.coerce.number().default(20),
        current: z.coerce.number().default(1),
        module: z.string().optional(),
        type: z.coerce.number().optional(),
        status: z.coerce.number().optional(),
        code: z.string().optional()
      })
    }
  })
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async getPermissionList(ctx: Context) {
    try {
      const query = (ctx.parsed?.query || ctx.request.query || {}) as Record<string, unknown>
      const size = normalizePositiveInt(query.size, 20, 100)
      const current = normalizePositiveInt(query.current, 1)
      const result = await permissionRepository.findByCriteria(
        {
          module: query.module ? String(query.module) : undefined,
          type: query.type !== undefined && query.type !== '' ? Number(query.type) : undefined,
          status: query.status !== undefined && query.status !== '' ? Number(query.status) : undefined,
          code: query.code ? String(query.code) : undefined
        },
        current,
        size
      )
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取权限点列表成功', data: result })
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.INTERNAL_ERROR)
    }
  }

  /**
   * 启用/停用权限点（权限点管理页 P2-4）
   */
  @routeConfig({
    method: 'put',
    path: '/permission/:id/status',
    summary: '启用/停用权限点',
    tags: ['权限管理'],
    description: '运维排查页用；停用 = 树中隐藏且不再进入用户码并集（存量授权保留），变更清权限码缓存'
  })
  @body(
    z.object({
      status: z.union([z.literal(0), z.literal(1)])
    })
  )
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async setPermissionStatus(ctx: Context) {
    try {
      const id = ctx.params?.id
      if (!id) {
        ctx.body = errorResponse('缺少 id', ResponseCode.BAD_REQUEST)
        return
      }
      const req = (ctx.request.body || {}) as { status?: unknown }
      await roleService.updatePermissionStatus(String(id), Number(req.status))
      ctx.body = successResponse(null, '权限点状态更新成功')
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.BAD_REQUEST)
    }
  }

  /**
   * 手工补充权限点（source=manual，权限点管理页 P2-4）
   */
  @routeConfig({
    method: 'post',
    path: '/permission',
    summary: '手工补充权限点',
    tags: ['权限管理'],
    description: '自动收集之外的运维兜底；module 统一取码冒号前缀；code 唯一'
  })
  @body(
    z.object({
      code: z.string().nonempty().describe('权限码，如 user:create'),
      name: z.string().nonempty().describe('显示名'),
      type: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).describe('1 page / 2 section / 3 action / 4 api'),
      remark: z.string().optional()
    })
  )
  @middlewares([jwtMust, permMust(PERMISSION_MANAGE)])
  async createPermission(ctx: Context) {
    try {
      const req = (ctx.request.body || {}) as { code?: string; name?: string; type?: number; remark?: string }
      await roleService.createManualPermission({
        code: String(req.code || ''),
        name: String(req.name || ''),
        type: Number(req.type),
        remark: req.remark ? String(req.remark) : undefined
      })
      ctx.body = successResponse(null, '权限点补充成功')
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, ResponseCode.BAD_REQUEST)
    }
  }
}

export { PermissionController }
