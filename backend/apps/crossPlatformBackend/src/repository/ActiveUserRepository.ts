/**
 * 真人活跃统计 Repository（方案 .docs/12-03/真人活跃看板方案.md）
 *
 * 三张登录态行为表各取 {date, userId} 两列明细，交给 Service 层跨表 Set 去重；
 * 只统计在册用户（user.status=1 且未软删，User 模型 paranoid 自动过滤 deletedAt）。
 * 日期一律 DATE_FORMAT 输出字符串——裸 DATE 经 mysql2 会转 UTC ISO 差 8 小时（既有坑位）。
 */
import { Op, Sequelize } from 'sequelize'
import User from '@/schema/user'
import UserPlayHistory from '@/schema/user/UserPlayHistory'
import BlogUserAction from '@/schema/blog/BlogUserAction'
import BlogComment from '@/schema/blog/BlogComment'
import { BaseRepository } from './BaseRepository'

export interface ActivityRow {
  date: string
  userId: string
}

export interface ActivityRows {
  play: ActivityRow[]
  interaction: ActivityRow[]
  validUserIds: string[]
}

export default class ActiveUserRepository extends BaseRepository<UserPlayHistory> {
  constructor() {
    super(UserPlayHistory)
  }

  /**
   * 取 since 起的三类登录态行为明细 + 在册用户 id 集合。
   * - 播放取 updatedAt（心跳刷新），首次观看的 createdAt 不算持续活跃
   * - 评论取 authorId（不是 userId），且 paranoid 自动排除软删评论
   */
  async listActivityRows(since: Date): Promise<ActivityRows> {
    const date = (col: string) => Sequelize.fn('DATE_FORMAT', Sequelize.col(col), '%Y-%m-%d')

    const [playRows, actionRows, commentRows] = await Promise.all([
      this.model.findAll({
        where: { updatedAt: { [Op.gte]: since } } as any,
        attributes: [[date('updatedAt'), 'date'], 'userId'],
        raw: true
      } as any) as unknown as ActivityRow[],
      BlogUserAction.findAll({
        where: { createdAt: { [Op.gte]: since } } as any,
        attributes: [[date('createdAt'), 'date'], 'userId'],
        raw: true
      } as any) as unknown as ActivityRow[],
      BlogComment.findAll({
        where: { createdAt: { [Op.gte]: since } } as any,
        attributes: [[date('createdAt'), 'date'], 'authorId'],
        raw: true
      } as any) as unknown as Array<{ date: string; authorId: string }>
    ])

    const interaction = [
      ...actionRows,
      ...commentRows.map(row => ({ date: row.date, userId: row.authorId }))
    ]
    // 只查窗口内出现过的用户，避免全表拉取（User paranoid 自动排除软删账号）
    const candidateIds = [...new Set([
      ...playRows.map(row => row.userId),
      ...interaction.map(row => row.userId)
    ])].filter(Boolean)
    const users = candidateIds.length
      ? await User.findAll({
        where: { id: { [Op.in]: candidateIds }, status: 1 } as any,
        attributes: ['id'],
        raw: true
      } as any) as unknown as Array<{ id: string }>
      : []

    return {
      play: playRows,
      interaction,
      validUserIds: users.map(row => String(row.id))
    }
  }
}

export const activeUserRepository = new ActiveUserRepository()
