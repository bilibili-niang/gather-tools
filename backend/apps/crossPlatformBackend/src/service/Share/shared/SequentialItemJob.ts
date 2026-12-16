/**
 * SequentialItemJob —— Share 域异步条目任务基类
 *
 * 2026-09-12 从 ShareLinkCheckService / ShareFileTreeService /
 * TmdbMetaService 四个逐字重复的任务样板中抽出（审查报告 B1）：
 *   jobId 生成 + 全局单任务锁（running 复用） + 后台执行异常兜底 publish finished + WS publish 小工具。
 * 计数 / progress·finished 负载结构 / 单条处理流程由子类钩子决定——四个任务的
 * summary 结构各自不同（valid/invalid/error vs updated/unchanged vs recovered/skipped vs
 * enriched/notFound/failed），不强行统一，避免参数地狱。
 *
 * 锁语义：state 非空且 status==='running' 视为占用；isRunning + startLocked 配对使用。
 * 兜底语义：runner 抛错时置 finished 并发布 finishedPayload（已完成部分汇总），
 * 避免订阅方进度提示永久挂起（原 TmdbMetaService 异常只 log 不 publish 的分叉已借此修复）。
 *
 * 0925 消息盒子：startLocked 可携带发起人（userId/type/label），携带时任务开始/结束事件
 * 落库 userMessage 并经 WS user-message:{userId} 实时推送（结束消息由子类 finishedMessage
 * 生成摘要；异常兜底路径同样会发，level=error）。消息是旁路，任何失败不影响任务推进。
 */
import { randomUUID } from 'node:crypto'
import { info as logInfo, error as logError } from '@/config/log4j'
import { realtimeEventBus } from '@/realtime/eventBus'
import { messageService } from '@/service/Message/MessageService'
import type { MessageLevel } from '@/repository/MessageRepository'

/** startJob 同步返回给前端的任务凭据（进度走 WS）——四个任务同构 */
export interface JobStart {
  /** 空 jobId = 没有待处理条目，不会启动任务 */
  jobId: string
  total: number
  /** true = 已有任务在跑，复用了该 jobId */
  reused: boolean
}

/** 任务发起人（消息盒子投递目标）；不传则不发消息（如 TmdbMetaService 纯占锁用法） */
export interface JobOwner {
  userId: string
  /** 消息 type，与 userMessage.type 对齐：link-check / tmdb-enrich / file-tree-refresh */
  type: string
  /** 展示名，如「链接检测」 */
  label: string
}

/** 任务内部状态最小集（子类扩展计数/items 等字段） */
export interface JobState {
  jobId: string
  total: number
  done: number
  status: 'running' | 'finished'
  /** 0925 消息盒子：发起人与任务标识（startLocked 可选注入） */
  userId?: string
  jobType?: string
  jobLabel?: string
  /** guard 异常兜底时记录，finishedMessage 据此降级为 error 级 */
  errorMessage?: string
  /** 0925 进度行：开始消息的行 id——publishProgress 逐条原位更新其 content（第 N/M 条：标题） */
  progressMessageId?: string
}

export abstract class SequentialItemJob<TState extends JobState> {
  /** 当前任务（全局单任务：防重复触发挤占防风控/外部配额节奏） */
  protected state: TState | null = null

  /** 日志前缀，如 '[ShareLinkCheck]' */
  protected abstract readonly logTag: string
  /** WS 事件 key 工厂 */
  protected abstract readonly eventKey: (jobId: string, event: 'progress' | 'finished') => string
  /** 条目间隔毫秒（防风控） */
  protected abstract readonly intervalMs: number

  /** 全局单任务锁：running 中 */
  protected isRunning(): boolean {
    return this.state?.status === 'running'
  }

  /** running 中再次触发的处置：默认复用当前 jobId（需要 409 等语义的任务覆盖本方法） */
  protected onConflictRunning(): JobStart {
    return { jobId: this.state!.jobId, total: this.state!.total, reused: true }
  }

  /** 初始 state（不含 jobId/status，由 startLocked 统一补齐） */
  protected abstract initState(total: number): Omit<TState, 'jobId' | 'status'>

  /** finished 事件负载（正常结束与异常兜底共用同一构造，异常时 items 即已完成部分） */
  protected abstract finishedPayload(state: TState): Record<string, unknown>

  /** 任务结束的消息盒子弹要（0925）：正常结束与异常兜底都会走到 */
  protected abstract finishedMessage(state: TState): { level: MessageLevel; title: string; content: string }

  /** 开新任务：生成 jobId + 占锁。空任务由调用方在调用前拦截（返回 jobId=''） */
  protected startLocked(total: number, owner?: JobOwner): TState {
    const state = {
      ...this.initState(total),
      jobId: randomUUID(),
      status: 'running',
      ...(owner ? { userId: owner.userId, jobType: owner.type, jobLabel: owner.label } : {})
    } as TState
    this.state = state
    if (owner) {
      // 任务开始回执（fire-and-forget：消息是旁路，不阻塞响应也不影响任务）；
      // 记下行 id——publishProgress 将把它升级为「活进度行」（第 N/M 条：标题）
      void messageService
        .notifyTaskEvent({
          userId: owner.userId,
          type: owner.type,
          jobId: state.jobId,
          level: 'info',
          title: `「${owner.label}」任务已开始`,
          content: `共 ${total} 条待处理，进度实时推送中`
        })
        .then((id) => {
          if (id) state.progressMessageId = id
        })
        .catch(() => {})
    }
    return state
  }

  /**
   * 后台执行守卫：不阻塞响应；runner 抛错时置 finished 并兜底发布 finished
   * （负载为已完成部分汇总），避免订阅方进度提示永久挂起
   */
  protected guard(state: TState, runner: () => Promise<void>): void {
    void runner().catch(async (err: any) => {
      logError(`${this.logTag} 任务执行异常 jobId=${state.jobId}: ${err?.message || err}`)
      state.errorMessage = String(err?.message || err).slice(0, 300)
      await this.publishFinished(state)
    })
  }

  /** 推送逐条进度（publish 失败不影响任务推进）；同时把消息盒子里的开始行升级为活进度行 */
  protected async publishProgress(state: TState, data: Record<string, unknown>): Promise<void> {
    await realtimeEventBus.publish({
      key: this.eventKey(state.jobId, 'progress'),
      data
    }).catch(() => {})
    // 消息盒子「进行到哪一步」（0925 用户需求）：开始行 content 原位改写为
    // 「第 N/M 条：标题」并经同 key 推送（前端按 id upsert），不产生新行不加未读。
    // 四个任务负载同构（item.title 或顶层 title），默认提取即可，子类零改动
    if (state.userId && state.jobType && state.progressMessageId) {
      const item = data.item as { title?: string } | undefined
      const title = String(item?.title ?? data.title ?? '').slice(0, 60)
      const current = Number(data.current ?? state.done)
      const total = Number(data.total ?? state.total)
      const content = title ? `第 ${current}/${total} 条：${title}` : `第 ${current}/${total} 条处理完成`
      void messageService
        .updateTaskProgress({
          messageId: state.progressMessageId,
          userId: state.userId,
          type: state.jobType,
          jobId: state.jobId,
          content
        })
        .catch(() => {})
    }
  }

  /** 发布任务完成事件 + 完成日志 + 消息盒子回执（0925） */
  protected async publishFinished(state: TState, doneLog?: string): Promise<void> {
    state.status = 'finished'
    await realtimeEventBus.publish({
      key: this.eventKey(state.jobId, 'finished'),
      data: this.finishedPayload(state)
    })
    if (state.userId && state.jobType) {
      const message = this.finishedMessage(state)
      await messageService.notifyTaskEvent({
        userId: state.userId,
        type: state.jobType,
        jobId: state.jobId,
        level: message.level,
        title: message.title,
        content: message.content
      })
    }
    if (doneLog) logInfo(`${this.logTag} ${doneLog}`)
  }

  /** 条目间隔防风控（最后一条由调用方控制不等待） */
  protected async sleep(): Promise<void> {
    await new Promise(r => setTimeout(r, this.intervalMs))
  }
}
