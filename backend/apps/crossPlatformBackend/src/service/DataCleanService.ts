/**
 * 数据清理服务（2026-10-22 自 DataCleanJob 内联逻辑下沉解耦）：
 * cron job 与工作流 dataClean* 节点共用同一实现。口径演进只改本文件。
 *
 * 2026-12-04 日志表治理增补：+cleanWorkflowRuns（workflow_run/step 保留期硬删，P0）、
 * +cleanIllegalRequests（illegal_request 保留期硬删，P2）；app_log 默认阈值统一 40/15（P1）。
 */
import { Op } from 'sequelize'
import CronLogRepository from '@/repository/CronLogRepository'
import AppLogRepository from '@/repository/AppLogRepository'
import messageRepository from '@/repository/MessageRepository'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import WorkflowRunStep from '@/schema/workflow/WorkflowRunStep'
import IllegalRequest from '@/schema/illegalRequest'
import { RUN_STATUS } from '@/config/workflowEnums'
import db from '@/config/db'

const DAY = 24 * 60 * 60 * 1000

/** cron_log 按保留天数硬删。返回删除行数 */
export async function cleanCronLogs(retentionDays = 90): Promise<number> {
  const days = Math.max(1, Math.floor(retentionDays) || 90)
  const cutoff = new Date(Date.now() - days * DAY)
  return new CronLogRepository().deleteBefore(cutoff)
}

/** app_log 超上限分批删最旧至目标大小 + OPTIMIZE 物理压缩（未超限不动作）。
 * DELETE 只标记行不缩表（实测删 4.7w 行 information_schema 仍报 136MB），
 * 每次清理后 OPTIMIZE 重建，物理大小与统计才真正回落。
 * 默认值 2026-12-04 由 100/50 统一为 40/15（对齐 cron 遗留配置，见 P1 口径统一）。 */
export async function cleanAppLog(maxSizeMB = 40, targetSizeMB = 15): Promise<{ deleted: number; beforeMB: number; afterMB: number }> {
  const max = Math.max(10, Number(maxSizeMB) || 40)
  const target = Math.max(1, Number(targetSizeMB) || 15)
  const repo = new AppLogRepository()
  const beforeMB = await repo.getSizeMB()
  let deleted = 0
  if (beforeMB > max) {
    deleted = await repo.cleanToSize(target)
    await repo.compactTable()
  }
  const afterMB = await repo.getSizeMB()
  return { deleted, beforeMB, afterMB }
}

/** 已读用户消息按保留天数硬删（未读不清理，避免吞掉用户没看的任务回执）。返回删除行数 */
export async function cleanReadMessages(retentionDays = 30): Promise<number> {
  const days = Math.max(1, Math.floor(retentionDays) || 30)
  const cutoff = new Date(Date.now() - days * DAY)
  return messageRepository.deleteReadBefore(cutoff)
}

/** workflow_run / workflow_run_step 按保留天数成对硬删（2026-12-04 日志表治理 P0）。
 *  两表此前零自动清理（45 天堆到 495MB，全库第二），唯一删除路径是管理端手动批量删。
 *  - 跳过 running（与 WorkflowService.deleteRuns 同口径：运行中的 run 被删会让引擎状态悬挂）
 *  - 先删步骤再删运行（同 deleteRuns：防孤儿步骤）
 *  - 分批 500 个 runId，避免超长 IN 列表；步骤表按 idx_step_run(runId,id) 走索引
 *  - 不做 OPTIMIZE：两表持续高频写入，删除释放的页会被后续写入复用，非膨胀源
 *  返回 { runsDeleted, stepsDeleted } */
export async function cleanWorkflowRuns(retentionDays = 14): Promise<{ runsDeleted: number; stepsDeleted: number }> {
  const days = Math.max(1, Math.floor(retentionDays) || 14)
  const cutoff = new Date(Date.now() - days * DAY)
  const BATCH = 500
  let runsDeleted = 0
  let stepsDeleted = 0
  let lastId = 0
  for (;;) {
    const runs = (await WorkflowRun.findAll({
      attributes: ['id'],
      where: {
        id: { [Op.gt]: lastId },
        createdAt: { [Op.lt]: cutoff },
        status: { [Op.ne]: RUN_STATUS.RUNNING }
      },
      order: [['id', 'ASC']],
      limit: BATCH,
      raw: true
    })) as Array<{ id: number }>
    if (!runs.length) break
    const ids = runs.map(r => Number(r.id))
    lastId = ids[ids.length - 1]
    stepsDeleted += await WorkflowRunStep.destroy({ where: { runId: { [Op.in]: ids } } })
    runsDeleted += await WorkflowRun.destroy({ where: { id: { [Op.in]: ids } } })
    if (ids.length < BATCH) break
  }
  return { runsDeleted, stepsDeleted }
}

/** illegal_request 按保留天数硬删（2026-12-04 日志表治理 P2）。
 *  paranoid 表故 force:true 真删；仅 404 未命中白名单路径写入，量小（月增 ~700 行），180 天保留。返回删除行数 */
export async function cleanIllegalRequests(retentionDays = 180): Promise<number> {
  const days = Math.max(1, Math.floor(retentionDays) || 180)
  const cutoff = new Date(Date.now() - days * DAY)
  return IllegalRequest.destroy({ where: { createdAt: { [Op.lt]: cutoff } }, force: true })
}

/** 硬删「确定性失效且无树」资源：linkStatus=2 是探测器确定性判死（非网络抖动），
 * 无树即无任何展示/内容价值。hasTree 生成列口径（SQL NULL 与 JSON null 都算无树），与建树队列一致 */
export async function purgeDeadNoTree(): Promise<number> {
  const Share = db.models.Share
  return Share.destroy({
    where: { deletedAt: null, linkStatus: 2, hasTree: 0 } as never,
    force: true
  })
}

/** 刷新落地页聚合快照（cron_config key = 'landing_summary_snapshot'，供 landingSummary 接口直接读取） */
export async function refreshLandingSnapshot(): Promise<void> {
  const { shareService } = await import('@/service/Share/ShareService')
  await shareService.refreshLandingSnapshot()
}

/** 刷新 sitemap XML 快照（cron_config key = 'sitemap_snapshot:<host>'，按站点分份，供 getSitemapXml 接口直接读取） */
export async function refreshSitemapSnapshot(): Promise<void> {
  const { refreshSitemapSnapshot } = await import('@/service/Share/SeoSitemapService')
  await refreshSitemapSnapshot()
}
