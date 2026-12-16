/**
 * 项目会话 store：四态状态机（E1 §5 矩阵的唯一事实源）。
 * 无项目 → 扫描中 → 有结果 / 无结果；分析编排经 preload（F6 worker 池）。
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

export type ProjectPhase = 'no-project' | 'scanning' | 'result' | 'empty'

export interface ScanStats {
  files: number
  symbols: number
  edges: number
  skippedParse: number
  issues: {
    unreferencedFile: number
    unreferencedExport: number
    cycle: number
    clonePair: number
    unusedDep: number
    missingDep: number
  }
  /** F10：本次分析实际生效的性能档（0 全量 / 1 降级 / 2 最小）与被降级关闭的能力 */
  mode?: 0 | 1 | 2
  skippedByMode?: string[]
}

export const useProjectStore = defineStore('project', () => {
  const projectPath = ref('')
  const projectName = ref('')
  const phase = ref<ProjectPhase>('no-project')
  const progress = ref<AnalyzeProgressPayload | null>(null)
  const stats = ref<ScanStats | null>(null)
  const lastError = ref('')
  const hasProject = computed(() => phase.value !== 'no-project')

  async function openProject(dir: string, options: { useCachedIndex?: boolean } = {}): Promise<void> {
    projectPath.value = dir
    projectName.value = dir.split(/[\\/]/).filter(Boolean).pop() ?? dir
    // E3 三分支：有索引 → 秒开（查询通道走引擎加载的索引；重扫手动触发）
    if (options.useCachedIndex) {
      phase.value = 'result'
      return
    }
    await startScan()
  }

  async function startScan(): Promise<void> {
    const bridge = window.codeScope
    if (!bridge) return
    phase.value = 'scanning'
    progress.value = { stage: 'parse', current: 0, total: 0 }
    lastError.value = ''
    try {
      // F10 §6：手动覆写的性能档随分析请求透传（auto = 引擎按文件数自动分级）
      const perf = await bridge.perf.get()
      const { jobId } = await bridge.analyze.start({
        projectRoot: projectPath.value,
        perfMode: (perf?.mode ?? 'auto') as 'auto' | 0 | 1 | 2,
      })
      bridge.analyze.onProgress(jobId, (p) => {
        progress.value = p
      })
      bridge.analyze.onFinish(jobId, (payload) => {
        stats.value = payload.result.stats
        phase.value = payload.result.stats.files > 0 ? 'result' : 'empty'
      })
    } catch (e) {
      lastError.value = String(e)
      phase.value = 'empty'
    }
  }

  async function cancelScan(): Promise<void> {
    await window.codeScope?.analyze.cancel()
    phase.value = 'result' // F6 §8：取消后展示上次结果（如有）
  }

  function closeProject(): void {
    projectPath.value = ''
    projectName.value = ''
    phase.value = 'no-project'
    stats.value = null
    progress.value = null
  }

  return {
    projectPath,
    projectName,
    phase,
    progress,
    stats,
    lastError,
    hasProject,
    openProject,
    startScan,
    cancelScan,
    closeProject,
  }
})
