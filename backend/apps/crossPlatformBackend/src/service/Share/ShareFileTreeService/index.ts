/**
 * Share 文件树刷新 Service（2026-09-12）
 *
 * 管理端「更新文件树」操作：对指定资源重新探测网盘分享的文件树，
 * 只写回 share.fileTree 列；2026-10-05 起探测有定论时顺带写 linkStatus/linkCheckedAt
 * （探测成功=分享页可访问=有效；网盘接口确认失效=无效；ERROR/不确定不触碰——
 * 原语义导致导入资源「有树/有失效结论但永久待检测」滞留，09-30 excel 波次 925 条实证）
 * 等健康字段，不污染链接检测统计）。
 *
 * 探测复用 verifyPanLink(fetchTree: true)（与链接检测同一入口，平台探测器分发），
 * 落库复用 buildFileTreeColumn（与链接检测顺带刷树同一格式，防两处漂移）。
 * 任务模型与 ShareLinkCheckService 同构：startJob 秒回 jobId，逐条进度经 WS 推送
 * （share:file-tree-refresh:{jobId}:progress / :finished），全局单任务防挤占。
 */

import ShareRepository from '@/repository/ShareRepository'
import CronJobRepository from '@/repository/CronJobRepository'
import { logCron } from '@/service/Cron/CronLogger'
import { verifyPanLink } from '../LinkCheck/panLinkChecker'
import { LINK_STATUS } from '@/config/shareEnums'
import { buildFileTreeColumn } from '../LinkCheck/fileTreeColumn'
import { synthesizeEd2kFileTree } from './ed2kTree'
import { info as logInfo, debug as logDebug, error as logError } from '@/config/log4j'
import { createShareFileTreeRefreshEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobState } from '../shared/SequentialItemJob'

export interface FileTreeRefreshInput {
  /** 精确指定资源 ID 列表（优先于 scope） */
  ids?: string[]
  /** scope=stale：重刷探测时间早于 before 的旧树（仅活链），用于树逻辑升级后的存量修复；
   * scope=noTree：为从未建树的活链首次建树（item 化补树，.docs/09-22 资源item化模型重构 步骤1）；
   * scope=noFid：重爬有树但缺 fid 的夸克资源（在线播放配套，2026-10-06），定量 limit 条 */
  scope?: 'stale' | 'noTree' | 'noFid'
  /** stale 模式的平台过滤（如 BAIDU），缺省全平台 */
  platform?: string
  /** stale 模式的探测时间阈值（YYYY-MM-DD，缺省 7 天前） */
  before?: string
  /** noFid 模式的定量条数（缺省整批，上限 BATCH_HARD_LIMIT=1000；定时任务按配置传） */
  limit?: number
  /** 触发人（0925 消息盒子：开始/结束回执投递目标） */
  userId?: string
  /** 并发道数（1~8，默认 1 串行防风控）。>1 时进度按完成序推进、条目间隔变为每道各自的节流；
   * 供本地辅助 worker 提速用，生产 cron 不传维持串行（2026-09-29） */
  concurrency?: number
}

export interface FileTreeRefreshJobStart {
  /** 空 jobId = 没有可处理的条目，不会启动任务 */
  jobId: string
  total: number
  /** true = 已有任务在跑，复用了该 jobId */
  reused: boolean
}

/** 单条刷新结果 */
export interface FileTreeRefreshItemResult {
  id: string
  title: string
  platform: string
  /** true = 本次探测到树并已写入 */
  updated: boolean
  /** 树是否被预算/上限截断 */
  truncated: boolean
  /** 平台直出的文件+目录总数（树截断时以此为准） */
  fileCount: number | null
  /** 未探测到树的原因（失效/需提取码/探测异常等） */
  reason: string
}

/** share:file-tree-refresh:{jobId}:progress 事件负载 */
export interface FileTreeRefreshProgressPayload {
  jobId: string
  current: number
  total: number
  item: FileTreeRefreshItemResult
  summary: { updated: number; unchanged: number; failed: number }
}

/** share:file-tree-refresh:{jobId}:finished 事件负载 */
export interface FileTreeRefreshSummary {
  total: number
  updated: number
  unchanged: number
  failed: number
  items: FileTreeRefreshItemResult[]
}

interface FileTreeRefreshJobState extends JobState {
  updated: number
  unchanged: number
  failed: number
  items: FileTreeRefreshItemResult[]
}

/** 单次条目上限：ids 模式与链接检测一致；stale/noTree 批刷放宽（异步串行 + 限频，后台跑） */
const HARD_LIMIT = 50
const BATCH_HARD_LIMIT = 1000
/** 条目间隔防风控（与 ShareLinkCheckService.REQUEST_INTERVAL_MS 对齐） */
const REQUEST_INTERVAL_MS = 800

export default class ShareFileTreeService extends SequentialItemJob<FileTreeRefreshJobState> {
  private shareRepo = new ShareRepository()

  protected readonly logTag = '[ShareFileTree]'
  protected readonly eventKey = createShareFileTreeRefreshEventKey
  protected readonly intervalMs = REQUEST_INTERVAL_MS

  protected initState(total: number): Omit<FileTreeRefreshJobState, 'jobId' | 'status'> {
    return { total, done: 0, updated: 0, unchanged: 0, failed: 0, items: [] }
  }

  protected finishedPayload(state: FileTreeRefreshJobState): Record<string, unknown> {
    return { total: state.items.length, updated: state.updated, unchanged: state.unchanged, failed: state.failed, items: state.items }
  }

  /** 消息盒子弹要（0925）：全部更新=success，有失败=warning，异常中断=error */
  protected finishedMessage(state: FileTreeRefreshJobState) {
    const total = state.items.length
    const summary = `共 ${total} 条：更新 ${state.updated} / 无树 ${state.unchanged} / 失败 ${state.failed}`
    if (state.errorMessage) {
      return { level: 'error' as const, title: '文件树刷新任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.failed > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: `文件树刷新完成（${total} 条）`, content: summary }
  }

  /** stale 目标解析：活链 + fileTree 非空 + probedAt 早于 before（可选平台过滤），旧树优先 */
  private async resolveStaleRows(input: FileTreeRefreshInput): Promise<Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>> {
    const rawBefore = (input.before || '').trim()
    // 字符串比较可行：probedAt 存 ISO 字符串，'2026-09-07T..' < '2026-09-08'
    const before = /^\d{4}-\d{2}-\d{2}$/.test(rawBefore)
      ? rawBefore
      : new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().slice(0, 10)
    const rows = (await this.shareRepo.findStaleTreeRows(
      before,
      input.platform ? String(input.platform).toUpperCase() : undefined,
      BATCH_HARD_LIMIT
    )) as any[]
    return rows.map(r => r.get({ plain: true }) as any)
  }

  /** noTree 目标解析：活链 + 从未建树（item 化补树），可选平台过滤，创建时间升序 */
  private async resolveNoTreeRows(input: FileTreeRefreshInput): Promise<Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>> {
    const rows = (await this.shareRepo.findNoTreeRows(
      input.platform ? String(input.platform).toUpperCase() : undefined,
      BATCH_HARD_LIMIT
    )) as any[]
    return rows.map(r => r.get({ plain: true }) as any)
  }

  /** noFid 目标解析：活链 + 有树无 fid 的夸克资源（在线播放配套），定量 limit 取最旧优先 */
  private async resolveNoFidRows(input: FileTreeRefreshInput): Promise<Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>> {
    const limit = Math.min(BATCH_HARD_LIMIT, Math.max(1, Math.floor(Number(input.limit) || BATCH_HARD_LIMIT)))
    const rows = (await this.shareRepo.findNoFidRows(
      input.platform ? String(input.platform).toUpperCase() : 'QUARK',
      limit
    )) as any[]
    return rows.map(r => r.get({ plain: true }) as any)
  }

  /** 启动异步刷新任务：立即返回 jobId，逐条进度经 WS 推送（全局单任务，重复触发复用） */
  async startJob(input: FileTreeRefreshInput): Promise<FileTreeRefreshJobStart> {
    if (this.isRunning()) return this.onConflictRunning() as FileTreeRefreshJobStart

    let rows: Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>
    if (!input.ids?.length && input.scope === 'stale') {
      rows = await this.resolveStaleRows(input)
    } else if (!input.ids?.length && input.scope === 'noTree') {
      rows = await this.resolveNoTreeRows(input)
    } else if (!input.ids?.length && input.scope === 'noFid') {
      rows = await this.resolveNoFidRows(input)
    } else {
      const ids = (input.ids || []).filter(Boolean).slice(0, HARD_LIMIT)
      if (ids.length === 0) return { jobId: '', total: 0, reused: false }
      rows = await this.shareRepo.findWhereIn(ids)
    }
    // 空任务不启动：瞬时结束的 finished 事件会在前端订阅前发布（事件总线无重放），前端会收不到
    if (rows.length === 0) {
      return { jobId: '', total: 0, reused: false }
    }

    const job = this.startLocked(
      rows.length,
      input.userId ? { userId: input.userId, type: 'file-tree-refresh', label: '文件树刷新' } : undefined
    )

    const concurrency = Math.min(8, Math.max(1, Math.floor(Number(input.concurrency) || 1)))
    logInfo(`${this.logTag} 任务启动 jobId=${job.jobId} 共 ${rows.length} 条（scope=${input.ids?.length ? 'ids' : input.scope || 'ids'} concurrency=${concurrency}）`)
    this.guard(job, () => this.runJob(job, rows, concurrency))

    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /**
   * 探测 + 只写 fileTree 列 + 推送进度。concurrency=1 时与原串行完全一致（输入序推进、
   * 条目间隔与链检一致防风控）；>1 时 N 道 runner 共享游标并发探测（条目间隔为每道各自
   * 的节流，聚合速率约 N 倍），进度与计数按完成序推进。计数/游标均为单线程同步递增无竞态。
   */
  /**
   * 刷新目标清单（2026-10-21 工作流原子化公开包装，startJob 复用同口径）：
   * ids 优先；scope=stale/noTree/noFid 三种批刷队列。
   */
  async listRefreshTargets(input: FileTreeRefreshInput): Promise<Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>> {
    if (input.ids?.length) return this.shareRepo.findWhereIn(input.ids.filter(Boolean).slice(0, HARD_LIMIT))
    if (input.scope === 'stale') return this.resolveStaleRows(input)
    if (input.scope === 'noFid') return this.resolveNoFidRows(input)
    return this.resolveNoTreeRows(input)
  }

  /**
   * 单条刷新（2026-10-21 工作流原子化抽出的公共方法，runJob.processOne 复用）：
   * ed2k 合成 / verifyPanLink 探测 / 写树+健康 / 无树哨兵，全流程不依赖 job 状态。
   * outcome 供调用方计数：updated=建树成功 / unchanged=无树哨兵 / failed=写回失败或探测异常。
   */
  async refreshOne(row: { id: string; title: string; platform: string; url: string; extractCode: string | null }): Promise<{
    item: FileTreeRefreshItemResult
    outcome: 'updated' | 'unchanged' | 'failed'
  }> {
    let item: FileTreeRefreshItemResult
    let outcome: 'updated' | 'unchanged' | 'failed' = 'unchanged'
    try {
      // ed2k 电驴链接：文件名/大小内嵌于链接本身，直接合成树（零网络）——
      // ed2k 走 eDonkey/Kad 网络（非 BT DHT），元数据需在线共享节点，2026 年基本不可得
      if (/^ed2k:\/\//i.test(row.url)) {
        const synthesized = synthesizeEd2kFileTree(row.url, row.title)
        if (synthesized) {
          await this.shareRepo.update(row.id, { fileTree: synthesized } as any)
          item = {
            id: row.id,
            title: row.title,
            platform: row.platform,
            updated: true,
            truncated: false,
            fileCount: synthesized.fileCount,
            reason: 'ed2k 链接内嵌元数据直接合成'
          }
          return { item, outcome: 'updated' }
        }
        // 畸形 ed2k 链接 → 落到下方常规探测（会失败写哨兵，无妨）
      }
      // 与链接检测同一探测入口：fetchTree=true 递归抓树；不携带健康字段语义
      const result = await verifyPanLink(row.url, { extractCode: row.extractCode, fetchTree: true })
      const fileTree = buildFileTreeColumn(result)
      item = {
        id: row.id,
        title: row.title,
        platform: row.platform,
        updated: false,
        truncated: fileTree?.truncated ?? false,
        fileCount: fileTree?.fileCount ?? result.fileCount ?? null,
        reason: result.reason
      }
      // 探测到文件树 → 只刷新 fileTree 列（探测不到保留原值，不覆盖为 null）
      if (fileTree) {
        try {
          // 2026-10-05 治本：探测成功即「分享页实际可访问」的权威证据，顺带写链接健康——
          // 原设计不触碰健康字段导致导入资源「有树但永久待检测」滞留（09-30 excel 波次 925 条实证）
          const healthPatch = result.linkStatus === LINK_STATUS.VALID
            ? { linkStatus: LINK_STATUS.VALID, linkCheckedAt: new Date() }
            : {}
          await this.shareRepo.update(row.id, { fileTree, ...healthPatch } as any)
          item.updated = true
          outcome = 'updated'
        } catch (err: any) {
          logError(`[ShareFileTree] 写回失败 id=${row.id}: ${err?.message}`)
          outcome = 'failed'
        }
      } else if (result.linkStatus === LINK_STATUS.ERROR) {
        // 2026-09-29 补丁：探测异常（网络超时/HTTP 错误）≠ 确认无树。verifyPanLink 从不
        // throw（probeShare 内部把网络异常归 ERROR），若走 unchanged+哨兵，一次网络抖动
        // 就会把活链藏进 30 天哨兵出队。此处计 failed、不写哨兵——行留队列下批自然重试。
        outcome = 'failed'
      } else {
        outcome = 'unchanged'
        // 2026-09-29 死队列修复：确认无树也写哨兵（fileTree.noTreeProbedAt），让
        // findNoTreeRows 的批刷队列把本行出队（30 天后哨兵过期才允许重试）——
        // 此前 unchanged 不写任何标记，探测不到树的行永远占住 createdAt 升序的队头
        // 被反复重探（生产实测每批 500 条更新率 0~14%，队列半年不前进）。
        // 哨兵行 $.tree 为 SQL NULL，HAS_TREE 双判仍判无树，不影响 C 端可见性口径。
        // 2026-10-05 治本：探测出确定性失效（如夸克接口「分享地址已失效」）时顺带写
        // 链接健康——失效结论是网盘接口的权威回答，不该只写哨兵而让链接状态永久待检测
        try {
          await this.shareRepo.update(row.id, {
            fileTree: { noTreeProbedAt: new Date().toISOString() },
            ...(result.linkStatus === LINK_STATUS.INVALID
              ? { linkStatus: LINK_STATUS.INVALID, linkCheckedAt: new Date() }
              : {})
          } as any)
        } catch (err: any) {
          logError(`[ShareFileTree] 无树哨兵写回失败 id=${row.id}: ${err?.message}`)
        }
      }
    } catch (err: any) {
      item = {
        id: row.id,
        title: row.title,
        platform: row.platform,
        updated: false,
        truncated: false,
        fileCount: null,
        reason: `探测异常: ${err?.message || err}`.slice(0, 160)
      }
      outcome = 'failed'
    }
    return { item, outcome }
  }

  private async runJob(
    job: FileTreeRefreshJobState,
    rows: Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>,
    concurrency = 1
  ) {
    const processOne = async (row: { id: string; title: string; platform: string; url: string; extractCode: string | null }) => {
      const { item, outcome } = await this.refreshOne(row)
      if (outcome === 'updated') job.updated++
      else if (outcome === 'failed') job.failed++
      else job.unchanged++

      job.items.push(item)
      job.done++

      // 逐条探测明细降 debug（批完成有汇总；明细仍落 detail.log 供排查）
      logDebug(
        `[ShareFileTree] [${job.done}/${job.total}] id=${row.id} platform=${row.platform} ` +
        `updated=${item.updated} fileCount=${item.fileCount ?? '-'} truncated=${item.truncated} ` +
        `reason=${(item.reason || '').slice(0, 80)}`
      )
      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        item,
        summary: { updated: job.updated, unchanged: job.unchanged, failed: job.failed }
      })
    }

    if (concurrency <= 1) {
      for (const [index, row] of rows.entries()) {
        await processOne(row)
        if (index < rows.length - 1) await this.sleep()
      }
    } else {
      let cursor = 0
      const worker = async () => {
        while (cursor < rows.length) {
          const row = rows[cursor++]
          await processOne(row)
          if (cursor < rows.length) await this.sleep()
        }
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, () => worker()))
    }

    logInfo(
      `${this.logTag} 任务完成 jobId=${job.jobId} 共 ${job.items.length} 条（更新 ${job.updated} / 无树 ${job.unchanged} / 失败 ${job.failed}）`
    )
    await this.publishFinished(job)

    // 2026-09-29 用户需求：批次完成统计回写 cron_log——管理后台「定时任务详情」可直接
    // 看到每批的消化结果（触发日志由 TreeRefreshJob 写，这里补完成统计一条）
    try {
      const cronRow = await new CronJobRepository().findEnabledByType('treeRefresh')
      if (cronRow) {
        await logCron({
          jobId: cronRow.id,
          jobName: cronRow.name,
          jobType: 'treeRefresh',
          triggerType: 'scheduled',
          level: 'success',
          message: `批次完成 jobId=${job.jobId} 共 ${job.items.length} 条：更新 ${job.updated} / 无树 ${job.unchanged} / 失败 ${job.failed}${job.errorMessage ? `（异常中断：${job.errorMessage.slice(0, 80)}）` : ''}`
        })
      }
    } catch (err: any) {
      logError(`${this.logTag} 批次统计回写 cron_log 失败: ${err?.message}`)
    }
  }
}

export const shareFileTreeService = new ShareFileTreeService()
