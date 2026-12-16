import apiRouter from '@/router/api-index'
import { permissionRepository } from '@/repository/PermissionRepository'
import { PERMISSION_TYPE } from '@/schema/permission'
import { info, error } from '@/config/log4j'

/** 收集到的单条 api 权限点 */
export interface CollectedPermission {
  code: string
  name: string
  type: number
  module: string
  remark: string
}

/**
 * 权限收集器（权限体系重建 2026-11-18，需求文档 §5.1）
 *
 * api 权限真源 = 路由中间件扫描：permMust(code) 工厂给返回的中间件挂 `permCode` 属性，
 * koa-swagger-decorator 把每个中间件独立推进 route chain（chain.push(...middlewares)），
 * 因此 router.stack 的 layer.middleware 里能原样读到带 permCode 的函数。
 *
 * 收集策略（§5.1）：
 *   - 按 code 幂等 upsert，source=auto；库里同名 manual 码不碰
 *   - 不自动删（接口下线只标 status=0），防滚动部署窗口期误清授权
 *   - 以代码为准纠正 type/module/remark（配置漂移自愈）
 */
export class PermissionCollectorService {
  /**
   * 扫描 apiRouter 组合栈，提取全部 permMust 标注
   * path 已含 /api 前缀（api-index 组合时由父 Router prefix 注入，实测 koa-router use() 会合并子栈）
   */
  collect(): CollectedPermission[] {
    const seen = new Map<string, CollectedPermission>()
    const stack: any[] = (apiRouter as any).stack || []

    for (const layer of stack) {
      // koa-router 12 的 Layer 把中间件存于 stack（middleware 字段不存在，实测 layer.middleware === undefined）
      const middlewares: any[] = layer.stack || layer.middleware || []
      const permMw = middlewares.find(m => m && typeof m === 'function' && m.permCode !== undefined)
      if (!permMw) continue

      const code: string = permMw.permCode
      if (seen.has(code)) continue

      const methods: string[] = (layer.methods || []).filter((m: string) => m !== 'HEAD')
      const method = methods[0] || 'GET'
      const path: string = layer.path || ''

      seen.set(code, {
        code,
        // 无独立中文名来源（swagger spec 由 registry 动态生成），显示名用码本身；
        // 运维定位靠 remark（method+path）
        name: code,
        type: PERMISSION_TYPE.API,
        module: code.split(':')[0] || 'unknown',
        remark: `${method} ${path}`
      })
    }

    return Array.from(seen.values())
  }

  /**
   * 幂等同步入库（initDatabase 完成后启动时调用）
   * 失败不阻塞启动（catch + error 日志）：权限表未同步时 permMust 按 403 安全失败并告警
   */
  async sync(): Promise<{ created: number; updated: number; skipped: number; total: number }> {
    const collected = this.collect()
    let created = 0
    let updated = 0
    let skipped = 0

    for (const item of collected) {
      try {
        const r = await permissionRepository.upsertAuto(item)
        if (r === 'created') created++
        else if (r === 'updated') updated++
        else skipped++
      } catch (err) {
        error(`[PermissionCollector] upsert 失败: ${item.code}`, err)
      }
    }

    info(`[PermissionCollector] api 权限收集完成: 共 ${collected.length} 码 (新建 ${created} / 纠正 ${updated} / 跳过 ${skipped})`)
    return { created, updated, skipped, total: collected.length }
  }
}

export const permissionCollectorService = new PermissionCollectorService()
