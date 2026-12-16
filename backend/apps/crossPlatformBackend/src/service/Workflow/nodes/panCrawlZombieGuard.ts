/**
 * 爬取僵尸守卫节点（业务方法节点，2026-10-22 拆分自 panCrawl 整节点）：
 * 单一逻辑 = 检查运行中爬取任务——超时僵尸标失败放行（canRun=true），
 * 活任务在跑则拦截（canRun=false，对齐 job「跳过本次」语义）。输出 { canRun, runningId? }。
 */
import type { NodeExecutor } from '../types'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'

const ZOMBIE_STALE_MS = 10 * 60 * 1000

export const panCrawlZombieGuardNode: NodeExecutor = {
  type: 'panCrawlZombieGuard',
  name: '爬取僵尸守卫',
  icon: 'ScanOutlined',
  group: 'business',
  outputHint: '{ canRun, runningId? }（canRun=false = 有活任务在跑，跳过本次）',
  configSchema: [],
  async run(ctx) {
    void ctx
    // 与 cron job 共用同一守卫实现：遍历全部 running 任务，避免只检查第一条导致僵尸漏回收。
    return panCrawlService.guardZombie(ZOMBIE_STALE_MS)
  }
}
