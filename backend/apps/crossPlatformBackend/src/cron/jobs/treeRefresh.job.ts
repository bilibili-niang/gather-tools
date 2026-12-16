/**
 * 文件树补全定时任务（treeRefresh）
 *
 * 0925 运营债闭环：excel 收录/磁力等资源无建树自动推进——无树资源的详情卡片
 * 被 D3「有树门槛」锁在首页外。2026-09-29 用户需求增强：
 *   1. 严格优先级：noTree（从未建树）余量 >0 时只推进 noTree；清零后才进入
 *      stale 旧树重探（probedAt 早于 staleDays 天，默认 10 天）
 *   2. 单批上限 1000 条（服务端 BATCH_HARD_LIMIT，串行 + 800ms 间隔防风控）
 *   3. 多平台适配：探测复用 verifyPanLink 的平台探测器分发（quarkProber/aliyunProber/
 *      baiduProber API 级；队列口径已在 findNoTreeRows 白名单限定为可建树平台）
 *   4. 批次完成统计由 ShareFileTreeService 回写 cron_log——管理后台「任务详情」
 *      可见触发记录 + 每批完成统计两类日志
 *
 * 全局单任务锁（SequentialItemJob）：批次进行中重复触发复用 jobId 幂等无害。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { shareFileTreeService } from '@/service/Share/ShareFileTreeService'
import ShareRepository from '@/repository/ShareRepository'
import { info as logInfo } from '@/config/log4j'

export interface TreeRefreshConfig {
  /** 是否自动补齐夸克旧树缺失的 fid（在线播放配套，2026-10-06）；队列优先级最高，清零后回落 noTree */
  enableFidBackfill: boolean
  /** noFid 每批定量条数（默认 200） */
  fidBackfillBatch: number
  /** 队列（noTree）清空后，是否继续重探旧树（probedAt 早于 staleDays 天前） */
  enableStaleRefresh: boolean
  /** stale 模式：重探多少天以上的旧树 */
  staleDays: number
}

export class TreeRefreshJob extends BaseJob {
  name = '文件树补全'
  type = 'treeRefresh'
  description = '定时爬取资源树：优先补从未建树的，其次重探 10 天未更新的旧树（每批≤1000，多平台探测器自动分发）'

  private treeService = shareFileTreeService
  private shareRepo = new ShareRepository()

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'enableFidBackfill', label: '自动补齐夸克旧树缺失 fid（在线播放）', type: 'boolean', default: true },
        { key: 'fidBackfillBatch', label: 'noFid 每批定量条数', type: 'number', default: 200, min: 10, max: 1000, required: false },
        { key: 'enableStaleRefresh', label: '无树队列清空后重探旧树', type: 'boolean', default: true },
        { key: 'staleDays', label: '旧树判定天数（probedAt 早于 N 天）', type: 'number', default: 10, min: 1, max: 90, required: false }
      ]
    }
  }

  async execute(config: TreeRefreshConfig, context: JobContext): Promise<JobResult> {
    void context
    // enableFidBackfill 缺省视为 true（老配置行无此键保持补齐能力），显式 false 才关
    const enableFid = config?.enableFidBackfill !== false
    const fidBatch = Math.min(1000, Math.max(10, Math.floor(Number(config?.fidBackfillBatch) || 200)))
    // enableStaleRefresh 缺省视为 true（老配置行无此键时保持重探能力），显式 false 才关
    const enableStale = config?.enableStaleRefresh !== false
    const staleDays = Math.min(90, Math.max(1, Number(config?.staleDays) || 10))

    // 严格优先级 0：noFid（有树缺 fid 的夸克资源）定量推进——有界队列（存量重爬完即清零，
    // 新爬树自带 fid 不再入队），清零后自动回落 noTree/stale 既有优先级
    if (enableFid) {
      const noFidRemaining = await this.shareRepo.countNoFidRows('QUARK')
      if (noFidRemaining > 0) {
        const start = await this.treeService.startJob({ scope: 'noFid', limit: fidBatch })
        if (!start.jobId) {
          return { success: true, message: `noFid 余量 ${noFidRemaining} 条但本批无可处理条目（可能均为进行中）`, data: { noFidRemaining, total: 0 } }
        }
        logInfo(`[TreeRefreshJob] noFid 批触发 jobId=${start.jobId} 定量 ${start.total}/${fidBatch}（余量 ${noFidRemaining}）${start.reused ? '（复用进行中）' : ''}`)
        return {
          success: true,
          message: `夸克缺 fid 旧树 ${noFidRemaining} 条，本批定量 ${start.total} 条重爬补 fid${start.reused ? '；已有批次进行中，已复用' : ''}`,
          data: { scope: 'noFid', noFidRemaining, total: start.total, reused: start.reused }
        }
      }
    }

    // 严格优先级 1：noTree（从未建树）余量 >0 时只推进 noTree
    const noTreeRemaining = await this.shareRepo.countNoTreeRows()
    if (noTreeRemaining > 0) {
      const start = await this.treeService.startJob({ scope: 'noTree' })
      if (!start.jobId) {
        return { success: true, message: `noTree 余量 ${noTreeRemaining} 条但本批无可处理条目（可能均为进行中）`, data: { noTreeRemaining, total: 0 } }
      }
      logInfo(`[TreeRefreshJob] noTree 批触发 jobId=${start.jobId} 共 ${start.total} 条（余量 ${noTreeRemaining}）${start.reused ? '（复用进行中）' : ''}`)
      return {
        success: true,
        message: `无树资源 ${noTreeRemaining} 条待补，已触发批次（每批 ≤1000 条，优先级高于旧树重探）${start.reused ? '；已有批次进行中，已复用' : ''}`,
        data: { scope: 'noTree', noTreeRemaining, total: start.total, reused: start.reused }
      }
    }

    // 严格优先级 2：noTree 清零后才进入 stale 旧树重探
    if (enableStale) {
      const before = new Date(Date.now() - staleDays * 24 * 3600 * 1000).toISOString().slice(0, 10)
      const start = await this.treeService.startJob({ scope: 'stale', before })
      if (start.jobId) {
        logInfo(`[TreeRefreshJob] stale 重探触发 jobId=${start.jobId} 共 ${start.total} 条（阈值 ${before}）`)
        return {
          success: true,
          message: `无树队列已清空，转旧树重探：probedAt 早于 ${before} 的共 ${start.total} 条${start.reused ? '（复用进行中批次）' : ''}`,
          data: { scope: 'stale', before, total: start.total, reused: start.reused }
        }
      }
      return { success: true, message: `无树队列已清空，${staleDays} 天内无过期旧树——全部资源树为最新`, data: { scope: 'none', total: 0 } }
    }

    return { success: true, message: '无树队列已清空，旧树重探未启用（enableStaleRefresh=false）', data: { scope: 'none', total: 0 } }
  }
}
