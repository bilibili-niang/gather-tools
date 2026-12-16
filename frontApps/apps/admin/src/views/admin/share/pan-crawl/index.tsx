/**
 * 网盘资源爬取页（/admin/share/pan-crawl；2026-11-19 json-render 重构）
 * 功能：创建爬取任务（手动关键词/自动模式）→ 同页跟踪进度（WS 实时 + 轮询兜底）→ 按任务查看结果。
 *
 * 【重构】主工作区渲染改为 json-render 声明式 spec 驱动（@pkg/json-render）：
 * - catalog/registry 见同目录 catalog.tsx；数据 → spec 见 spec.ts
 * - 页面只保留：store 数据接线、action handler（选任务/两个方向分页）、创建任务 Drawer（强表单交互保留原生）
 * - 布局由 spec 表达：Workspace 双栏（任务记录 / 进度+结果）
 */
import { defineComponent, computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Drawer } from '@pkg/ui'
import { JSONUIProvider, Renderer } from '@pkg/json-render'
import { usePanCrawlStore } from '@/store/pan-crawl'
import TaskForm from './components/TaskForm'
import { panCrawlRegistry } from './catalog'
import { buildPanCrawlSpec } from './spec'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '网盘资源爬取',
  order: 0,
  requiresAuth: true,
  role: 'admin'
}

const RUNNING_STATUSES = ['pending', 'running']

export default defineComponent({
  name: 'PanCrawlIndex',
  setup() {
    const { t } = useI18n()
    const store = usePanCrawlStore()
    const createOpen = ref(false)

    onMounted(async () => {
      await store.fetchTaskList()
      // 优先定位执行中/等待中的任务，否则选最新一条
      const initial = store.taskList.find(task => RUNNING_STATUSES.includes(task.status)) || store.taskList[0]
      if (initial) {
        await store.selectTask(initial.id, initial)
      }
    })

    onBeforeUnmount(() => {
      store.stopProgressPolling()
      store.clearRealtimeSubscriptions()
    })

    // ---------- 声明式 spec（数据变化自动重建） ----------
    const panCrawlSpec = computed(() =>
      buildPanCrawlSpec({
        taskList: store.taskList,
        taskTotal: store.taskTotal,
        taskCurrent: store.taskCurrent,
        taskSize: store.taskSize,
        taskListLoading: store.taskListLoading,
        activeTaskId: store.activeTaskId,
        currentTask: store.currentTask,
        currentProgress: store.currentProgress,
        resources: store.resources,
        resourceTotal: store.resourceTotal,
        resourceCurrent: store.resourceCurrent,
        resourceSize: store.resourceSize,
        resourceListLoading: store.resourceListLoading
      })
    )

    /**
     * 分页方向事件 → 目标页推算（emit 不带载荷；store 页码成功后才回写，连点安全：
     * 方向页越过边界时请求原样发出由后端裁剪，页码与列表保持一致）
     */
    const stepTaskPage = (delta: number) => {
      const target = store.taskCurrent + delta
      if (target < 1) return
      void store.fetchTaskList({ current: target }).then(() => {
        // 翻页后自动选中该页第一个任务，保持右侧详情始终有内容
        if (store.taskList[0]) {
          void store.selectTask(store.taskList[0].id, store.taskList[0])
        }
      })
    }

    const stepResourcePage = (delta: number) => {
      const target = store.resourceCurrent + delta
      if (target < 1) return
      void store.changeResourcePage(target)
    }

    /** ActionProvider handlers：spec 的 on.* → 页面逻辑（JSONUIProvider 统一注入） */
    const actionHandlers: Record<string, (params?: Record<string, unknown>) => void> = {
      selectTask: (params) => {
        const taskId = String(params?.taskId ?? '')
        if (taskId) void store.selectTask(taskId)
      },
      taskPagerPrev: () => stepTaskPage(-1),
      taskPagerNext: () => stepTaskPage(1),
      resourcePagerPrev: () => stepResourcePage(-1),
      resourcePagerNext: () => stepResourcePage(1)
    }

    return () => (
      <div class="pan-crawl-page jr-page">
        <div class="pan-crawl-page__header">
          <div>
            <p>{t('shareAdmin.crawl.intro')}</p>
          </div>
          <Button type="primary" onClick={() => { createOpen.value = true }}>{t('shareAdmin.crawl.createTask')}</Button>
        </div>

        <Drawer
          title={t('shareAdmin.crawl.createTask')}
          width={520}
          open={createOpen.value}
          onClose={() => { createOpen.value = false }}
          rootClassName="pan-crawl-create-drawer"
        >
          <TaskForm
            onCancel={() => { createOpen.value = false }}
            onCreated={() => { createOpen.value = false }}
          />
        </Drawer>

        <JSONUIProvider registry={panCrawlRegistry} handlers={actionHandlers}>
          <Renderer spec={panCrawlSpec.value} registry={panCrawlRegistry} />
        </JSONUIProvider>
      </div>
    )
  }
})
