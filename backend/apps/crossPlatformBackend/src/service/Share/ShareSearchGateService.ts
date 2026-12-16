/**
 * ShareSearchGateService — C 端公开搜索闸门配置 Service（2026-11-19 设置页入口）
 *
 * 纯转发层：核心读写/缓存/清洗都在 shared/searchGates（ShareRepository 也要读闸门，
 * 放 shared 避免 repo → service 反向依赖，itemGroupKey 先例）。本文件保留类形态
 * 是为了与 QuarkPlayService 等域内 Service 组织方式一致，controller 从这里 import。
 */

import {
  DEFAULT_SEARCH_GATES,
  getShareSearchGates,
  invalidateSearchGatesCache,
  readSearchGatesFromDb,
  saveSearchGates
} from '@/service/Share/shared/searchGates'
import type { PublicScopeGates } from '@/service/Share/shared/searchGates'

export type { PublicScopeGates as ShareSearchGates }
export { DEFAULT_SEARCH_GATES }

class ShareSearchGateService {
  /** 热路径读（30s 缓存）——供需要在事务外自行取口径的调用方使用 */
  async getGates(): Promise<PublicScopeGates> {
    return getShareSearchGates()
  }

  /** 管理端读（GET 接口）：绕缓存回源 + updatedAt + 是否配置过 */
  getGatesWithMeta() {
    return readSearchGatesFromDb()
  }

  /** 保存（PUT 接口）：清洗后全量替换 + 回填缓存 */
  saveGates(input: unknown) {
    return saveSearchGates(input)
  }

  /** 写路径失效 */
  invalidateCache(): void {
    invalidateSearchGatesCache()
  }
}

export const shareSearchGateService = new ShareSearchGateService()
