/**
 * F6 分析 worker 入口：在 worker_threads 中运行引擎流水线。
 * 职责：接收 { jobId, projectRoot, options } → 执行 analyze → 回传 progress/finished/failed。
 * 崩溃语义：任何未捕获异常 → process.exit(1)（主进程按 F6 状态机处理）。
 */
import { parentPort, workerData } from 'node:worker_threads'
import { analyze, type AnalyzeOptions, type AnalyzeResult } from '../../engine/src/pipeline'

interface WorkerInit {
  /** 内存上限提示值（MB）；engine 侧当前仅记录，主动防御由主进程监控触发 exit */
  memoryLimitMb?: number
}

const init = (workerData ?? {}) as WorkerInit
void init

if (parentPort) {
  parentPort.on('message', async (msg: { type: string; jobId: string; projectRoot: string; options?: AnalyzeOptions }) => {
    if (msg?.type !== 'analyze') return
    const { jobId, projectRoot } = msg
    try {
      const options: AnalyzeOptions = {
        ...(msg.options ?? {}),
        onProgress: (progress) => {
          parentPort?.postMessage({ type: 'progress', jobId, progress })
        },
      }
      const result: AnalyzeResult = await analyze(projectRoot, options)
      parentPort?.postMessage({ type: 'finished', jobId, result })
    } catch (e) {
      // 引擎异常按 F6 语义以非零退出（主进程检测 exit 事件走恢复状态机）
      parentPort?.postMessage({ type: 'failed', jobId, error: String(e) })
      process.exit(1)
    }
  })
}
