/**
 * 用户消息仓储（0925 消息盒子）
 *
 * 全部 Sequelize schema 查询（AGENTS §17.19 禁原生 SQL）；按接收人 userId 圈数据，
 * 不存在跨用户查询路径。列表按 createdAt 倒序 + 轻量 COUNT。
 */
import { Op } from 'sequelize'
import UserMessage from '@/schema/user/UserMessage'

export type MessageLevel = 'info' | 'success' | 'warning' | 'error'

export interface MessageCreateInput {
  userId: string
  type: string
  level: MessageLevel
  title: string
  content?: string | null
  jobId?: string | null
}

class MessageRepository {
  async create(input: MessageCreateInput) {
    return UserMessage.create({
      userId: input.userId,
      type: input.type,
      level: input.level,
      title: input.title.slice(0, 190),
      content: input.content ? input.content.slice(0, 1000) : null,
      jobId: input.jobId || null
    } as any)
  }

  /** 分页列表（status 可选：'unread' 只看未读）；返回 plain 行 + total */
  async listByUser(
    userId: string,
    opts: { status?: 'unread'; current: number; size: number }
  ) {
    const where: Record<string, unknown> = { userId }
    if (opts.status === 'unread') where.status = 0
    const { rows, count } = await UserMessage.findAndCountAll({
      where,
      order: [['createdAt', 'DESC'], ['id', 'ASC']],
      limit: opts.size,
      offset: (opts.current - 1) * opts.size
    })
    return {
      records: rows.map((r) => r.get({ plain: true })),
      total: count
    }
  }

  async unreadCount(userId: string) {
    return UserMessage.count({ where: { userId, status: 0 } })
  }

  /** 标记已读（只动本人消息）；返回实际更新行数 */
  async markRead(userId: string, ids: string[]) {
    if (!ids.length) return 0
    const [affected] = await UserMessage.update(
      { status: 1, readAt: new Date() },
      { where: { userId, id: { [Op.in]: ids }, status: 0 } }
    )
    return affected
  }

  async markAllRead(userId: string) {
    const [affected] = await UserMessage.update(
      { status: 1, readAt: new Date() },
      { where: { userId, status: 0 } }
    )
    return affected
  }

  /** 清空已读（硬删本人已读行，未读不受影响） */
  async clearRead(userId: string) {
    return UserMessage.destroy({ where: { userId, status: 1 } })
  }

  /**
   * 进行中消息的内容原位更新（0925 消息盒子·进度行）：任务开始行随逐条进度改写
   * content（第 N/M 条：标题），行 id 不变——前端按 id upsert，未读数不受影响。
   * 只动本人行；返回更新后的 plain（供 WS 推送），行不存在返回 null
   */
  /** 启动清理用：任务行（开始行 + 终态行）——按 userId+jobId 分组后才能判「开始行无终态」 */
  async findAllStartedTasks() {
    return UserMessage.findAll({
      where: {
        [Op.or]: [
          { title: { [Op.like]: '%任务已开始%' } },
          { title: { [Op.like]: '%完成%' } },
          { title: { [Op.like]: '%失败%' } },
          { title: { [Op.like]: '%中断%' } }
        ]
      },
      order: [['createdAt', 'ASC']]
    })
  }

  async updateContent(id: string, userId: string, content: string) {
    const [affected] = await UserMessage.update(
      { content: content.slice(0, 1000) },
      { where: { id, userId } }
    )
    if (!affected) return null
    const row = await UserMessage.findOne({ where: { id, userId } })
    return row ? row.get({ plain: true }) : null
  }

  /**
   * 任务进行中消息原位升级为终态（2026-12-13 AI 识别占位修复）：
   * 同一行改写 title/level/content，前端按 id upsert 原位刷新，不再新增第二条消息——
   * 从根上消除「进行中」与「完成」并存导致进行中行永久占位的现象。
   * 只动本人行；返回更新后的 plain（供 WS 推送），行不存在返回 null。
   */
  async finalizeTaskMessage(
    id: string,
    userId: string,
    patch: { title: string; level: MessageLevel; content: string }
  ) {
    const [affected] = await UserMessage.update(
      {
        title: patch.title.slice(0, 190),
        level: patch.level,
        content: patch.content.slice(0, 1000)
      },
      { where: { id, userId } }
    )
    if (!affected) return null
    const row = await UserMessage.findOne({ where: { id, userId } })
    return row ? row.get({ plain: true }) : null
  }

  /** dataClean 用：删除 N 天前的已读消息 */
  async deleteReadBefore(date: Date) {
    return UserMessage.destroy({ where: { status: 1, createdAt: { [Op.lt]: date } } })
  }

  /** 任务日志回查（0930）：取 jobId 对应的本用户消息行（时间窗锚点），同时充当归属校验 */
  async findAllByJobId(userId: string, jobId: string) {
    return UserMessage.findAll({
      where: { userId, jobId },
      order: [['createdAt', 'ASC']],
      attributes: ['id', 'type', 'createdAt']
    })
  }
}

export default new MessageRepository()
