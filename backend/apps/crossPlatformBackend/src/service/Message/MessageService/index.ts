/**
 * MessageService —— 用户消息盒子（0925）
 *
 * 两个职责：
 * 1. 管理端查询/已读操作（列表 / 未读数 / 标记已读 / 全部已读 / 清空已读）——数据范围锁死本人；
 * 2. notifyTaskEvent：异步任务（SequentialItemJob 体系）的开始/结束事件落库 userMessage 并经
 *    WS user-message:{userId} 实时推给接收人，前端铃铛角标即时 +1、面板头部插入。
 *
 * 进度明细不落库（WS 一次性消费，总线无重放），落库的是任务生命周期回执：
 * 开始（info）/ 结束（success|warning|error，由子任务按汇总判定）。
 */
import { Op } from 'sequelize'
import { error as logError, info as logInfo } from '@/config/log4j'
import { BusinessError } from '@/utils'
import Share from '@/schema/share/Share'
import messageRepository, { type MessageLevel } from '@/repository/MessageRepository'
import { realtimeEventBus } from '@/realtime/eventBus'
import { createUserMessageEventKey } from '@/realtime/eventKey'
import { normalizePositiveInt as normalizePage } from '@behind/common'

// 消息 job type → app_log 日志 [Tag]（SequentialItemJob 各子任务的 logTag，0930）
const JOB_TYPE_LOG_TAG: Record<string, string> = {
  'file-tree-refresh': 'ShareFileTree',
  'link-check': 'ShareLinkCheck',
  'tmdb-enrich': 'ItemEnrich',
  'excel-import': 'ShareExcelImport',
  // 2026-10-05 AI 识别按钮：审查引擎日志带 [AiReview] 前缀（logInfo 单条结果/完成汇总）
  'ai-review': 'AiReview',
  // 2026-12-10 条目页「LLM 识别并匹配」：ItemLlmMatchJob 逐条日志带 [ItemLlmMatch] 前缀
  'item-llm-match': 'ItemLlmMatch',
}

export interface TaskEventInput {
  userId: string
  /** 任务类型：link-check / tmdb-enrich / file-tree-refresh */
  type: string
  jobId?: string | null
  level: MessageLevel
  title: string
  content?: string | null
}

export interface UserMessagePlain {
  id: string
  userId: string
  type: string
  level: string
  title: string
  content: string | null
  jobId: string | null
  status: number
  readAt: Date | null
  createdAt: Date
}

class MessageService {
  /**
   * 任务事件：落库 + WS 实时推。落库失败只记日志（消息是旁路，不能反过来打断任务）。
   * 返回消息行 id（落库失败返回 null）——SequentialItemJob 用它把开始行升级为「活进度行」
   */
  async notifyTaskEvent(input: TaskEventInput): Promise<string | null> {
    try {
      const row = await messageRepository.create(input)
      const plain = row.get({ plain: true }) as UserMessagePlain
      await realtimeEventBus.publish({
        key: createUserMessageEventKey(input.userId),
        data: plain
      }).catch(() => {})
      return plain.id
    } catch (err: any) {
      logError(`[MessageService] 任务消息落库失败 type=${input.type} userId=${input.userId}: ${err?.message || err}`)
      return null
    }
  }

  /**
   * 进行中消息的进度原位更新（0925 补「刮削进行到哪一步」）：任务开始行的 content
   * 随逐条进度改写（第 N/M 条：标题），行 id 不变并经同 key WS 推最新内容——
   * 前端按 id upsert 原位刷新，不产生新行不加未读。失败只记日志
   */
  async updateTaskProgress(input: {
    messageId: string
    userId: string
    type: string
    jobId?: string | null
    content: string
  }): Promise<void> {
    try {
      const plain = await messageRepository.updateContent(input.messageId, input.userId, input.content)
      if (!plain) return
      await realtimeEventBus.publish({
        key: createUserMessageEventKey(input.userId),
        data: plain
      }).catch(() => {})
    } catch (err: any) {
      logError(`[MessageService] 进度消息更新失败 type=${input.type} messageId=${input.messageId}: ${err?.message || err}`)
    }
  }

  /**
   * 进行中消息原位升级为终态（2026-12-13）：AI 识别等不新建完成行的任务用它把
   * 「进行中」行就地改写为「完成/中断」，前端按 id upsert 原位刷新——消除
   * 「进行中」与「完成」两条并存、进行中永久占位的现象。失败只记日志。
   */
  async finalizeTaskMessage(input: {
    messageId: string
    userId: string
    type: string
    title: string
    level: MessageLevel
    content: string
  }): Promise<void> {
    try {
      const plain = await messageRepository.finalizeTaskMessage(
        input.messageId,
        input.userId,
        { title: input.title, level: input.level, content: input.content }
      )
      if (!plain) return
      await realtimeEventBus.publish({
        key: createUserMessageEventKey(input.userId),
        data: plain
      }).catch(() => {})
    } catch (err: any) {
      logError(`[MessageService] 终态消息更新失败 type=${input.type} messageId=${input.messageId}: ${err?.message || err}`)
    }
  }

  /**
   * 服务启动清理：进程重启会杀死进行中的批次任务，其「任务已开始」活进度行
   * 永远停在最后一条进度且无完成行（僵尸行，用户观感=任务卡死）。
   * 按 userId+jobId 分组，组内无「完成/失败/中断」终态行 → 最新开始行原位追加中断说明。
   * 幂等：已带中断标注的组跳过。放启动时执行一次即可（运行中的任务由自身收尾）
   */
  async finalizeStaleProgressMessages(): Promise<number> {
    try {
      const rows = (await messageRepository.findAllStartedTasks()) as UserMessagePlain[]
      const groups = new Map<string, UserMessagePlain[]>()
      for (const r of rows) {
        const key = `${r.userId}:${r.jobId ?? ''}`
        const list = groups.get(key)
        if (list) list.push(r)
        else groups.set(key, [r])
      }
      let fixed = 0
      for (const group of groups.values()) {
        const ended = group.some(
          (r) => /完成|失败|中断|已结束/.test(r.title) || /（服务重启/.test(r.content ?? '')
        )
        if (ended) continue
        const last = group[group.length - 1]
        await messageRepository.updateContent(last.id, last.userId, `${last.content ?? '任务进行中'}
（服务重启，任务已中断）`)
        fixed += 1
      }
      if (fixed) logInfo(`[MessageService] 启动清理僵尸任务进度行 ${fixed} 组（服务重启未收尾）`)
      return fixed
    } catch (err: any) {
      logError(`[MessageService] 僵尸进度行清理失败: ${err?.message || err}`)
      return 0
    }
  }

  async list(userId: string, opts: { current?: unknown; size?: unknown; status?: unknown }) {
    const current = normalizePage(opts.current, 1)
    const size = normalizePage(opts.size, 20, 100)
    const { records, total } = await messageRepository.listByUser(userId, {
      status: opts.status === 'unread' ? 'unread' : undefined,
      current,
      size
    })
    return { records, total, current, size, pages: Math.ceil(total / size) }
  }

  async unreadCount(userId: string) {
    return messageRepository.unreadCount(userId)
  }

  async markRead(userId: string, ids: string[]) {
    return messageRepository.markRead(userId, ids.filter(Boolean))
  }

  async markAllRead(userId: string) {
    return messageRepository.markAllRead(userId)
  }

  async clearRead(userId: string) {
    return messageRepository.clearRead(userId)
  }

  /**
   * 任务执行日志回查（0930 消息点击展开）：逐条明细不在消息里，落在 app_log。
   * 窗口 = 本 jobId 全部消息行的 createdAt 极值 ±10s，category 由消息 type 映射日志
   * [Tag]（SequentialItemJob 系任务的逐条/分片日志均以该 tag 打头）。不加 jobId 过滤：
   * 文件树/链检的逐条行、excel 导入的分片行都不带 jobId，只有启动/完成行带。
   * 多写入方（生产容器/本地 worker）+ 批量异步 flush 下自增 id 与时间序不一致，
   * 窗口必须按 createdAt 圈（0930 实测 id 圈窗混入数天前旧行）。消息归属由仓库查询圈死。
   */
  async taskLog(userId: string, jobId: string) {
    const msgs = (await messageRepository.findAllByJobId(userId, jobId)) as any[]
    if (msgs.length === 0) throw new BusinessError('消息不存在', 404)
    const tag = JOB_TYPE_LOG_TAG[msgs[0].type]
    if (!tag) return { lines: [], start: null, finish: null }
    const times = msgs.map((m) => new Date(m.createdAt).getTime())
    const from = new Date(Math.min(...times) - 10_000)
    // 进行中任务只有「开始」一条消息：窗口封顶在 +10s 会把后续逐条日志全漏掉（2026-12-10
    // item-llm-match 用户反馈：任务还在跑，展开明细却空）。有多条（开始+完成）才用极值封窗。
    const to = msgs.length > 1 ? new Date(Math.max(...times) + 10_000) : new Date()
    const { default: AppLogRepository } = await import('@/repository/AppLogRepository')
    const appLogRepo = new AppLogRepository()
    const rows = await appLogRepo.findAll({
      where: { category: tag, createdAt: { [Op.gte]: from, [Op.lte]: to } },
      order: [['createdAt', 'ASC']],
      limit: 300,
      attributes: ['id', 'level', 'message', 'createdAt']
    })
    // jobId 隔离：带 jobId= 的日志行（2026-12-10 起新任务）只认本 job，防同 category 并发任务
    // 串台；旧任务逐条行不带 jobId，维持时间窗口行为不变。
    const lines = rows
      .filter((r: any) => {
        const embedded = /jobId=(\S+)/.exec(String(r.message))?.[1]
        return !embedded || embedded === jobId
      })
      .map((r: any) => ({ id: r.id, level: r.level, message: r.message, createdAt: r.createdAt }))
    // 明细可读性（0930 用户反馈）：逐条行里的裸资源 id 回填标题/平台（含软删行；
    // 硬删资源查不到则前端落短 id 展示——确定性契约，非兜底分支）
    const shareIds = [...new Set(lines.flatMap((l) => [...String(l.message).matchAll(/id=([0-9a-f]{16,32})/g)].map((m) => m[1])))]
    let titles: Record<string, { title: string; platform: string }> = {}
    if (shareIds.length > 0) {
      const shares = await Share.findAll({
        where: { id: { [Op.in]: shareIds } },
        attributes: ['id', 'title', 'platform'],
        paranoid: false
      })
      titles = Object.fromEntries(shares.map((sh: any) => [sh.id, { title: sh.title, platform: sh.platform }]))
    }
    return { lines, titles }
  }
}

export const messageService = new MessageService()
