/**
 * 播放记录 Service（2026-10-15，B 站式继续观看）
 *
 * upsert 粒度：userId × shareId × fid；心跳上报（15s 节流，前端负责）+ 关闭/暂停终报。
 * 历史页列表倒序 updatedAt；进度查询供播放器 seek 恢复。全部登录态（jwtMust）。
 */
import { Op } from 'sequelize'
import { literal } from 'sequelize'
import UserPlayHistory from '@/schema/user/UserPlayHistory'
import UserPlayHistoryRepository from '@/repository/UserPlayHistoryRepository'
import { normalizePositiveInt } from '@behind/common'

export interface PlayReportInput {
  userId: string
  shareId: string
  fid: string
  videoTitle?: string
  fileName?: string
  posterPath?: string | null
  platform?: string
  duration?: number | null
  position: number
}

export class PlayHistoryService {
  /** 心跳/终报 upsert：存在即刷新进度与冗余字段，否则建行 */
  async report(input: PlayReportInput): Promise<{ id: string }> {
    const [row, created] = await UserPlayHistory.findOrCreate({
      where: { userId: input.userId, shareId: input.shareId, fid: input.fid },
      defaults: {
        id: (await import('uuid')).v4().replace(/-/g, ''),
        userId: input.userId,
        shareId: input.shareId,
        fid: input.fid,
        videoTitle: input.videoTitle || '',
        fileName: input.fileName || '',
        posterPath: input.posterPath ?? null,
        platform: input.platform || '',
        duration: input.duration ?? null,
        position: Math.max(0, Math.floor(input.position))
      }
    })
    if (!created) {
      // 进度只进不退（重复上报/换源重开不至于把已看进度抹掉）
      const position = Math.max(row.position, Math.floor(input.position))
      await row.update({
        position,
        duration: input.duration ?? row.duration,
        videoTitle: input.videoTitle || row.videoTitle,
        fileName: input.fileName || row.fileName,
        posterPath: input.posterPath ?? row.posterPath,
        platform: input.platform || row.platform
      })
    }
    return { id: row.id }
  }

  /** 恢复进度查询（播放器打开时） */
  async getProgress(userId: string, shareId: string, fid: string): Promise<{ position: number; duration: number | null } | null> {
    const row = await UserPlayHistory.findOne({ where: { userId, shareId, fid } })
    if (!row) return null
    return { position: row.position, duration: row.duration }
  }

  /** 历史页分页列表（updatedAt 倒序；schema 查询下沉 UserPlayHistoryRepository，并行分页） */
  async list(userId: string, query: { current?: unknown; size?: unknown }) {
    const current = normalizePositiveInt(query.current, 1)
    const size = Math.min(normalizePositiveInt(query.size, 20), 100)
    const { records, total } = await new UserPlayHistoryRepository().pageByUser(userId, { current, size })
    return { records, total, current, size }
  }

  /** 全局未完成列表（继续观看置顶）：与前端 finished 口径一致，时长未知也算未完成；
   *  独立接口，不改 list 分页排序，历史页时间线语义保持不变。 */
  async unfinished(userId: string, limit = 50) {
    const size = Math.min(normalizePositiveInt(limit, 50), 100)
    return new UserPlayHistoryRepository().findUnfinishedByUser(userId, size)
  }

  /** 单条删除（硬删） */
  async remove(userId: string, id: string): Promise<void> {
    await UserPlayHistory.destroy({ where: { userId, id } })
  }

  /** 清空（硬删全部） */
  async clear(userId: string): Promise<number> {
    return UserPlayHistory.destroy({ where: { userId } })
  }

  /** 继续观看（最近一条未看完的）——预留；历史页首卡即它 */
  async latestUnfinished(userId: string) {
    return UserPlayHistory.findOne({
      where: { userId, duration: { [Op.gt]: literal('`position` + 60') } },
      order: [['updatedAt', 'DESC']]
    })
  }
}

export const playHistoryService = new PlayHistoryService()
