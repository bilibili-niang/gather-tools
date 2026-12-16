/**
 * 资源审查维度定义（纯函数模块，2026-10-14 工程化优化 C1 抽出以便单测）
 *
 * 维度口径详见 ShareReviewService/index.ts 头注释；此处零 ORM 模型依赖，
 * 仅用 sequelize 的 literal（hasTree STORED 生成列查询口径见迁移 2026-10-08-001）。
 */

import { Op, literal } from 'sequelize'
import { LINK_STATUS } from '@/config/shareEnums'

/** 审查维度标识（前端统计卡/列表切换共用） */
export type ReviewDimension = 'invalid' | 'invalidNoTree' | 'noTree' | 'recycled'

export const REVIEW_DIMENSIONS: ReviewDimension[] = ['invalid', 'invalidNoTree', 'noTree', 'recycled']

export const isReviewDimension = (value: string): value is ReviewDimension =>
  (REVIEW_DIMENSIONS as string[]).includes(value)

const HAS_TREE_ZERO = literal('`share`.`hasTree` = 0')

/** 各维度 where（活行靠 paranoid 默认过滤，回收站需 paranoid:false 显式捞软删行） */
export function dimensionWhere(dimension: ReviewDimension) {
  switch (dimension) {
    case 'invalid':
      return { linkStatus: LINK_STATUS.INVALID }
    case 'invalidNoTree':
      return { linkStatus: LINK_STATUS.INVALID, [Op.and]: [HAS_TREE_ZERO] }
    case 'noTree':
      return { [Op.and]: [HAS_TREE_ZERO] }
    case 'recycled':
      return { linkStatus: LINK_STATUS.INVALID, deletedAt: { [Op.ne]: null } }
  }
}

/** 回收站维度查询需 paranoid:false（Share 是 paranoid 模型，默认过滤软删行） */
export const isRecycledDimension = (dimension: ReviewDimension) => dimension === 'recycled'
