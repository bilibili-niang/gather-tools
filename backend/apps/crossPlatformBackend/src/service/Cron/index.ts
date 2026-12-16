/**
 * Cron 模块入口（向后兼容 + 实装版 v2）
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §12.1-1
 *
 * startCrons() 导出签名保持不变 —— main.ts 的调用点与 CRON_ENABLED 开关行为兼容。
 * 内部委托给 @/cron 的 initCron()（seed 内置任务 + 启动 DB 驱动调度器），
 * 取代旧 schedulerService.ts（setInterval 版，3 个内置 Share 任务已迁移为 shareMaintain job）。
 *
 * 启用：.env 设置 CRON_ENABLED=true
 */

import { info, error as logError } from '@/config/log4j'
import { initCron, shutdownCron } from '@/cron'

let stopped: (() => void) | null = null

export async function startCrons() {
  // main.ts 调用点不 await，这里必须自吞异常避免 unhandled rejection
  try {
    await initCron()
    stopped = () => shutdownCron()
  } catch (err) {
    logError('[cron] 调度器启动失败:', err)
  }
  return stopped
}

export function stopCrons() {
  stopped?.()
  stopped = null
}

export { scheduler } from '@/cron/scheduler'

// 进程退出时清理（不阻塞）
function onExit() {
  info('[cron] process exiting, stopping scheduler')
  stopCrons()
}
process.once('SIGINT', onExit)
process.once('SIGTERM', onExit)
