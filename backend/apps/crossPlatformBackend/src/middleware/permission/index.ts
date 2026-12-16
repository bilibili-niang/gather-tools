import { Context, Next } from 'koa'
import { roleService } from '@/service/PermissionService'
import { error, warn as logWarn, detailOnlyLogger } from '@/config/log4j'
import { getTokenFromHeader, jwtDecrypt as jwtDecryption, ResponseCode } from '@/utils'
import { JWTPayload } from '@/types'
import { isDevelopmentEnv } from '@behind/common'

/** 判断是否为本地请求：dev 自动放行仅限回环地址；私网段（192.168/10.x）等同外部网络 */
const isLocal = (ctx: Context): boolean => {
  const ip = ctx.ip || ctx.request.ip || ''
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

/**
 * 角色校验中间件：用户命中任一所需角色即放行
 *
 * 角色制权限模型（2026-09 重构）只有三级访问策略：
 *   public —— 不挂中间件；login —— 仅 jwtMust；admin —— jwtMust + roleMust('admin')
 * 后台管理接口一律 roleMust('admin')，不再维护细粒度权限码
 */
export const roleMust = (...roles: string[]) => {
  return async (ctx: Context, next: Next) => {
    // 开发环境 + 本地访问：直接放行
    if (isDevelopmentEnv() && isLocal(ctx)) {
      detailOnlyLogger.trace(`[roleMust] Dev 本地放行: ${ctx.method} ${ctx.path}, 跳过角色: ${roles.join(', ')}`)
      await next()
      return
    }

    const token = getTokenFromHeader(ctx)
    if (!token) {
      ctx.status = 401
      ctx.body = { code: ResponseCode.UNAUTHORIZED, success: false, msg: '未登录或登录已过期' }
      return
    }

    let userId: string | null = null
    try {
      const payload = jwtDecryption(token) as JWTPayload
      if (payload?.id) userId = String(payload.id)
    } catch (_) {
      // 令牌解析失败（伪造/格式异常）——记 warn 入 app_log 供安全审计（2026-10-26 A2；此前完全静默）
      logWarn(`[roleMust] JWT 解析失败: ${ctx.method} ${ctx.path} ip=${ctx.ip}`)
    }

    if (!userId) {
      ctx.status = 401
      ctx.body = { code: ResponseCode.UNAUTHORIZED, success: false, msg: '未登录或登录已过期' }
      return
    }

    try {
      const userRoles = await roleService.getUserRoleNames(userId)
      const hasRole = roles.some(r => userRoles.includes(r))
      if (!hasRole) {
        ctx.status = 403
        ctx.body = { code: ResponseCode.FORBIDDEN, success: false, msg: `权限不足，需要角色: ${roles.join(', ')}` }
        return
      }
      await next()
    } catch (err) {
      error('角色检查失败:', err)
      ctx.status = 500
      ctx.body = { code: ResponseCode.INTERNAL_ERROR, success: false, msg: '权限检查失败' }
    }
  }
}

/**
 * 权限码校验中间件（权限体系重建 2026-11-18，.docs/11-18/权限体系重建需求文档.md §5.2）
 *
 * 与 roleMust 共存（渐进切换）：存量 roleMust('admin') 全部不动，新增/需细控接口用 permMust。
 * 鉴权链：dev 回环放行 → 401 未登录 → admin 超管短路 → 权限码并集命中 → 否则 403。
 * 返回的中间件挂 `permCode` 属性，供 PermissionCollectorService 启动扫描收集（api 权限真源）。
 */
export const permMust = (code: string) => {
  const mw = async (ctx: Context, next: Next) => {
    // 开发环境 + 本地访问：直接放行（与 roleMust 同口径）
    if (isDevelopmentEnv() && isLocal(ctx)) {
      detailOnlyLogger.trace(`[permMust] Dev 本地放行: ${ctx.method} ${ctx.path}, 跳过权限: ${code}`)
      await next()
      return
    }

    const token = getTokenFromHeader(ctx)
    if (!token) {
      ctx.status = 401
      ctx.body = { code: ResponseCode.UNAUTHORIZED, success: false, msg: '未登录或登录已过期' }
      return
    }

    let userId: string | null = null
    try {
      const payload = jwtDecryption(token) as JWTPayload
      if (payload?.id) userId = String(payload.id)
    } catch (_) {
      logWarn(`[permMust] JWT 解析失败: ${ctx.method} ${ctx.path} ip=${ctx.ip}`)
    }

    if (!userId) {
      ctx.status = 401
      ctx.body = { code: ResponseCode.UNAUTHORIZED, success: false, msg: '未登录或登录已过期' }
      return
    }

    try {
      // admin 超管短路：放行一切（不查权限码，权限体系故障时的兜底通道）
      if (await roleService.isSuperAdmin(userId)) {
        await next()
        return
      }

      const codes = await roleService.getUserPermissionCodes(userId)
      if (codes.includes(code)) {
        await next()
        return
      }

      // 配置漂移兜底：代码已声明该码但 Permission 表缺失（同步未跑/接口先上线）——安全失败 + 告警
      const exists = await roleService.permissionCodeExists(code)
      if (!exists) {
        error(`[permMust] 权限码未入树: ${code} (${ctx.method} ${ctx.path}) —— 权限收集/同步未覆盖该接口，已按 403 安全失败`)
      }
      ctx.status = 403
      ctx.body = { code: ResponseCode.FORBIDDEN, success: false, msg: `权限不足，需要权限: ${code}` }
    } catch (err) {
      error('权限码检查失败:', err)
      ctx.status = 500
      ctx.body = { code: ResponseCode.INTERNAL_ERROR, success: false, msg: '权限检查失败' }
    }
  }
  // 收集标记：PermissionCollectorService 扫描 router.stack 时读取
  ;(mw as any).permCode = code
  return mw
}
