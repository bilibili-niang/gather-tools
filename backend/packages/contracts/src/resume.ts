/**
 * 简历域契约（前后端单一真源）
 *
 * 迁移自：frontApps/packages/resume/src/types/resume.ts 的 Resume 主实体（注释自认
 * 「与后端 resume 表契约对齐」）+ 三处双写的投递状态枚举：
 * - 后端 DeliverController.ts:21 DELIVER_STATUS + DELIVER_STATUS_LABELS + zod literal
 * - 前端 resume/deliver/index.tsx STATUS_OPTIONS
 *
 * 数字枚举 0-4，DB 已存值，双端一致；收敛为一处后各消费方派生。
 */

/** 投递状态数字枚举（resume_deliver.status，DB 已存值不可改语义） */
export const DELIVER_STATUS = {
  /** 投递中 */
  DELIVERING: 0,
  /** 已查看 */
  VIEWED: 1,
  /** 约面 */
  INTERVIEW: 2,
  /** 已拒 */
  REJECTED: 3,
  /** offer */
  OFFER: 4
} as const

export type DeliverStatusValue = (typeof DELIVER_STATUS)[keyof typeof DELIVER_STATUS]

/** 投递状态 → 文案真源（后端 DELIVER_STATUS_LABELS / 前端 STATUS_OPTIONS 双写收敛于此） */
export const DELIVER_STATUS_LABELS = {
  0: '投递中',
  1: '已查看',
  2: '约面',
  3: '已拒',
  4: 'offer'
} as const satisfies Record<DeliverStatusValue, string>

/** 全部合法状态值列表（运行时校验用；zod 的 z.enum 只收 string，数字枚举用 includes 判定） */
export const DELIVER_STATUS_VALUES = [0, 1, 2, 3, 4] as const

/** 运行时判定：值是否为合法投递状态 */
export const isDeliverStatus = (value: unknown): value is DeliverStatusValue =>
  (DELIVER_STATUS_VALUES as readonly unknown[]).includes(value)

/** 简历主实体（resume 表行，序列化数据在 data 字段、封面在 img 字段） */
export interface Resume {
  id: string
  userId: string
  title: string
  img?: string
  /** 序列化 JSON：store.toObject() 产出的 { content, themeConfig } */
  data: string
  /** 是否公开: 1公开 0私密 */
  isPublic?: number
  createdAt: string
  updatedAt: string
}
