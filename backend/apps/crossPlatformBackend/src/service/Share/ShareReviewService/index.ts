/**
 * Share 审查 Service - 无效/无树资源人工审查候选队列（2026-10-13 资源审查页）
 *
 * 职责只做「圈候选」：按维度列出待人工审查的 share 行，硬删动作不在此处——
 * 复检走 ShareLinkCheckService（POST /share/link-check 精确 ids），删除走
 * ShareService 的 batch-delete → batch-hard-delete 两步（软删后硬删双保险）。
 *
 * 维度口径：
 * - invalid       活行 linkStatus=2（确定性失效，复检后仍失效可删）
 * - invalidNoTree 活行 linkStatus=2 且 hasTree=0（最安全的硬删对象）
 * - noTree        活行 hasTree=0（含活链无树=缺码，仅参考，不作硬删候选）
 * - recycled      已软删且 linkStatus=2（已经过 shareMaintain 14 天软删门槛，可直接硬删）
 *
 * hasTree 为 STORED 生成列（模型未声明），查询一律 literal（见 ShareRepository 同款惯例）。
 */

import Share from '@/schema/share/Share'
import { normalizePositiveInt } from '@behind/common'
import { dimensionWhere, isRecycledDimension, isReviewDimension, REVIEW_DIMENSIONS, type ReviewDimension } from './dimensions'

const LIST_ATTRIBUTES = [
  'id', 'title', 'platform', 'status', 'linkStatus', 'linkCheckedAt',
  'linkCheckReason', 'sourceType', 'extractCode', 'createdAt', 'updatedAt', 'deletedAt'
]

class ShareReviewService {
  /** 各维度候选计数（审查页顶部统计卡） */
  async summary() {
    const counts = await Promise.all(
      REVIEW_DIMENSIONS.map(dimension => {
        const recycled = isRecycledDimension(dimension)
        return Share.count({
          where: dimensionWhere(dimension),
          ...(recycled ? { paranoid: false } : {})
        }) as Promise<number>
      })
    )
    return REVIEW_DIMENSIONS.reduce<Record<ReviewDimension, number>>(
      (acc, dimension, i) => ({ ...acc, [dimension]: counts[i] }),
      {} as Record<ReviewDimension, number>
    )
  }

  /** 审查候选分页列表（不含大 JSON 列；复检/删除动作由既有接口承担） */
  async list(params: { dimension: string; current?: unknown; size?: unknown }) {
    if (!isReviewDimension(params.dimension)) {
      throw new Error(`未知审查维度：${params.dimension}`)
    }
    const current = normalizePositiveInt(params.current, 1)
    const size = Math.min(normalizePositiveInt(params.size, 20), 100)
    const recycled = isRecycledDimension(params.dimension)
    const { rows, count } = await Share.findAndCountAll({
      where: dimensionWhere(params.dimension),
      attributes: LIST_ATTRIBUTES,
      // 最久未复检的排前面（人工审查优先消化陈年失效）
      order: [['linkCheckedAt', 'ASC'], ['createdAt', 'ASC']],
      limit: size,
      offset: (current - 1) * size,
      ...(recycled ? { paranoid: false } : {})
    })
    return { records: rows, total: count, current, size }
  }
}

export const shareReviewService = new ShareReviewService()
