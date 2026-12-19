/**
 * 网盘爬取 - 任务进度面板组件（页面私有组件）
 *
 * 职责：展示当前选中任务的实时进度——标题/状态标签、关键词进度条、五项统计
 *       （导入/提取/去重/关键词成功/失败）、错误信息与运行提示；零产出时给出专门提示。
 * 上游：由 pan-crawl/index.tsx 的 json-render spec（ProgressPanel）渲染挂载。
 * 数据源：usePanCrawlStore（activeTaskId / currentTask / currentProgress）。
 * 口径：进度百分比按「已处理关键词 / 总关键词」计算（非资源数）；
 *       successCount 是成功执行完的关键词个数，与「共 0 条资源」并不矛盾。
 */
import { computed, defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { Empty, Spin, Tag } from '@pkg/ui'
import { usePanCrawlStore } from '@/store/pan-crawl'
import { CRAWL_STATUS_TAG_LABEL } from '@/constants/crawl'
import { formatTaskTime, getTaskTitle } from '../taskDisplay'

export default defineComponent({
  name: 'TaskProgress',
  setup() {
    const { t } = useI18n()
    // ---- 数据源：网盘爬取 store（当前任务 / 实时进度） ----
    const store = usePanCrawlStore()
    // ---- 派生值：关键词进度百分比 + 是否运行中（含 pending） ----
    const percent = computed(() => {
      const progress = store.currentProgress
      if (!progress || !progress.totalKeywords) return 0
      return Math.min(100, Math.round((progress.processedKeywords / progress.totalKeywords) * 100))
    })
    const running = computed(() => {
      const status = store.currentProgress?.status
      return status === 'running' || status === 'pending'
    })

    // ---- 渲染：未选任务 → 进度加载中 → 进度条 + 统计 + 状态提示 ----
    return () => {
      if (!store.activeTaskId) {
        return (
          <section class="pan-crawl-panel pan-crawl-task-progress">
            <Empty description={t('shareAdmin.crawl.selectTaskHint')} />
          </section>
        )
      }
      // 选中任务但进度尚未返回时显示加载中，避免闪现空态
      if (!store.currentProgress) {
        return (
          <section class="pan-crawl-panel pan-crawl-task-progress">
            <div class="pan-crawl-progress-loading"><Spin /></div>
          </section>
        )
      }

      const progress = store.currentProgress
      const status = CRAWL_STATUS_TAG_LABEL[progress.status] || { label: progress.status, color: 'default' }
      const statusText = status.labelKey ? t(status.labelKey) : status.label
      const stats = [
        { label: t('shareAdmin.crawl.statImported'), value: progress.importedCount, tone: progress.importedCount > 0 ? 'is-success' : '' },
        { label: t('shareAdmin.crawl.statExtracted'), value: progress.extractedCount, tone: '' },
        { label: t('shareAdmin.crawl.statDedup'), value: progress.duplicateCount, tone: '' },
        // 口径 = 成功执行完的关键词个数（非资源数）：全部关键词执行成功但零提取时，与「共 0 条资源」并不矛盾
        { label: t('shareAdmin.crawl.statKwOk'), value: progress.successCount, tone: '' },
        { label: t('shareAdmin.crawl.statKwFail'), value: progress.failCount, tone: progress.failCount > 0 ? 'is-danger' : '' }
      ]

      return (
        <section class="pan-crawl-panel pan-crawl-task-progress">
          <div class="pan-crawl-panel__heading">
            <div>
              <h3>{store.currentTask ? getTaskTitle(store.currentTask) : t('shareAdmin.crawl.taskDetail')}</h3>
              {store.currentTask && (
                <p class="pan-crawl-muted">{t('shareAdmin.crawl.createdAt', { time: formatTaskTime(store.currentTask.createdAt) })}</p>
              )}
            </div>
            <Tag color={status.color}>{statusText}</Tag>
          </div>
          {progress.totalKeywords > 0 && (
            <div class="pan-crawl-progress-line">
              <progress class="pan-crawl-progress" max="100" value={percent.value} />
              <span class="pan-crawl-progress-line__text">
                {t('shareAdmin.crawl.kwProgress', {
                  processed: progress.processedKeywords,
                  total: progress.totalKeywords,
                  percent: percent.value,
                })}
              </span>
            </div>
          )}
          <div class="pan-crawl-stat-strip">
            {stats.map(stat => (
              <div key={stat.label} class={{ 'pan-crawl-stat-strip__item': true, [stat.tone]: !!stat.tone }}>
                <span>{stat.label}</span>
                <strong>{stat.value}</strong>
              </div>
            ))}
          </div>
          {store.currentTask?.errorMessage && <p class="pan-crawl-error">{store.currentTask.errorMessage}</p>}
          {!store.currentTask?.errorMessage && running.value && (
            <p class="pan-crawl-muted">{t('shareAdmin.crawl.runningHint')}</p>
          )}
          {!store.currentTask?.errorMessage && progress.status === 'success' && progress.successCount > 0 && progress.extractedCount === 0 && progress.importedCount === 0 && progress.duplicateCount === 0 && (
            <p class="pan-crawl-muted">{t('shareAdmin.crawl.zeroYieldHint')}</p>
          )}
        </section>
      )
    }
  }
})
