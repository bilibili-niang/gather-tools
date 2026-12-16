/**
 * 批量重匹配 fieldMask 归一化（纯函数，零副作用 import，供单测与接口层共用）。
 */
import type { RebindFieldMask } from '@/service/Share/MetaMatchService'

/**
 * - 未传 mask 时默认只换主绑定 tmdbMeta（最小权限：不碰 title/manualMatch）
 * - 无论传什么，tmdbMeta 必带（本次操作语义就是重绑主身份）
 * - forceRematch=true 时必须带 manualMatch 掩码，否则 rebindWithMask 的双重门控不解锁；
 *   该掩码只影响「允许写」，真正清除仍受 clearManualMatch 选项控制，二者缺一不可
 */
export function normalizeRematchFieldMask(
  fieldMask: RebindFieldMask | undefined,
  forceRematch: boolean
): RebindFieldMask {
  return {
    ...(fieldMask ?? {}),
    share: [...new Set([
      ...(fieldMask?.share ?? ['tmdbMeta']),
      'tmdbMeta',
      ...(forceRematch ? ['manualMatch'] : [])
    ])]
  }
}
