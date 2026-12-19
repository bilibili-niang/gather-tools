/**
 * 定时任务管理页
 *
 * 列表：useSearchTable（筛选：名称/类型/状态）+ useTableAction（查看/编辑/启停/执行/删除）
 * 表单与详情：components/JobForm、components/JobDetail 弹层
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §7.3.1
 */
import { defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Tag, message } from '@pkg/ui'
import type { TableProps } from '@pkg/ui'
import { useSearchTable, useTableAction, formatDate } from '@pkg/core'
import { commonDelete } from '@pkg/utils'
import {
  listCronJobs,
  startCronJob,
  stopCronJob,
  executeCronJob,
  deleteCronJob,
  getCronJobTypes,
  type CronJob,
  type JobType
} from '@/api/cron'
import JobForm from './components/JobForm'
import JobDetail from './components/JobDetail'
import type { RouteMeta } from '@/router/routeMeta'
import { CRON_STATUS_TAG_LABEL } from '@/constants/cron'
import './index.scss'

/** 列定义类型：记录类型锚定 CronJob、排除分组列（fork antd ColumnType，见 vc-table/interface.ts） */
type CronColumn = Exclude<Exclude<TableProps<CronJob>['columns'], undefined>[number], { children?: unknown }>
/** 列 customRender 回调参数：从 antd 真实签名提取（text 在 fork 声明中即为 any，如实保留） */
type CronRenderCell = Parameters<NonNullable<CronColumn['customRender']>>[0]
/** onInterceptRequest 参数最小类型：RequestParams 未从 @pkg/core 包根导出，按本页筛选键声明（current/size 恒存在） */
interface CronSearchParams {
  current: number
  size: number
  keyword?: string
  type?: string
  status?: string
}

export const routeMeta: RouteMeta = {
  title: '定时任务',
  order: 40,
  requiresAuth: true,
  role: 'admin',
  fillHeight: true
}

export default defineComponent({
  name: 'CronJobList',
  setup() {
    // ---- 状态：任务类型字典 / 表单与详情弹层开关 / 当前任务 ----
    const { t } = useI18n();
    const jobTypes = ref<JobType[]>([])
    const showForm = ref(false)
    const showDetail = ref(false)
    const currentJob = ref<CronJob | null>(null)

    // ---- 任务类型字典加载 ----
    onMounted(async () => {
      const res = await getCronJobTypes()
      jobTypes.value = res?.getData() || []
    })

    const refresh = () => {
      void tableRefresh()
    }

    // 运行中任务的进度展示靠列表数据刷新，15s 轮询保证「当前进度」列近实时
    const pollTimer = setInterval(refresh, 15000)
    onBeforeUnmount(() => clearInterval(pollTimer))

    // ---- 行操作：启停 / 执行 / 删除 / 编辑 / 查看日志 ----
    const handleStart = async (record: CronJob) => {
      await startCronJob(record.id)
      refresh()
    }

    const handleStop = async (record: CronJob) => {
      await stopCronJob(record.id)
      refresh()
    }

    const handleExecute = async (record: CronJob) => {
      const res = await executeCronJob(record.id)
      // ResponseChain 无 .data 属性，取值走 getData()；后端对重复触发返回 logId '' 表示跳过
      if (res?.getData()?.logId === '') {
        message.info('任务正在执行中，本次触发已跳过')
      }
      refresh()
    }

    const handleDelete = (record: CronJob) => {
      // commonDelete：确认 + 高危防线统一；成功/失败提示由 api 层 reqToast 负责（successMsg 静默防双弹）
      commonDelete(
        {
          name: record.name,
          id: record.id,
          tip: '删除任务',
          successMsg: '',
          customContent: (r: { name: string }) => (
            <>{t("workflow.editor.cronList.delConfirm", { name: r.name })}</>
          )
        },
        deleteCronJob,
        refresh
      )
    }

    const handleEdit = (record: CronJob) => {
      currentJob.value = record
      showForm.value = true
    }

    const handleView = (record: CronJob) => {
      currentJob.value = record
      showDetail.value = true
    }

    // ---- 列表：筛选（名称/类型/状态）+ 列定义 + 操作列 ----
    const { Table, refresh: tableRefresh } = useSearchTable({
      key: 'cron-job-list',
      className: 'cron-job-list',
      requestURL: '/api/cron/jobs',
      toolbar: (
        <Button
          type="primary"
          onClick={() => {
            currentJob.value = null
            showForm.value = true
          }}
        >
          {t("workflow.editor.cronList.newJob")}
        </Button>
      ),
      filter: () => ({
        list: [
          { key: 'keyword', label: '任务名称', type: 'input', fixed: true, flex: 4 },
          {
            key: 'type',
            label: '任务类型',
            type: 'select',
            fixed: true,
            flex: 4,
            config: {
              options: [
                { value: '', label: '全部' },
                ...jobTypes.value.map(t => ({ value: t.type, label: t.name }))
              ]
            }
          },
          {
            key: 'status',
            label: '状态',
            type: 'select',
            fixed: true,
            flex: 4,
            config: {
              options: [
                { value: '', label: '全部' },
                { value: 'idle', label: '空闲' },
                { value: 'running', label: '运行中' },
                { value: 'paused', label: '已暂停' },
                { value: 'error', label: '异常' }
              ]
            }
          }
        ]
      }),
      onInterceptRequest: (params: CronSearchParams) => ({
        current: params.current,
        size: params.size,
        keyword: params.keyword,
        type: params.type || undefined,
        status: params.status || undefined
      }),
      table: {
        columns: [
          { dataIndex: 'name', title: '任务名称', minWidth: 180 },
          {
            dataIndex: 'type',
            title: '类型',
            width: 110,
            customRender: ({ record }: CronRenderCell) => {
              const jt = jobTypes.value.find(t => t.type === record.type)
              return jt?.name || record.type
            }
          },
          {
            dataIndex: 'schedule',
            title: '调度规则',
            width: 160,
            customRender: ({ record }: CronRenderCell) => {
              if (record.scheduleType === 'cron') return record.schedule || '-'
              if (record.scheduleType === 'interval') {
                const unitLabel: Record<string, string> = { minute: '分钟', hour: '小时', day: '天' }
                const unit = record.intervalUnit
                return `每 ${record.intervalValue} ${(unit && unitLabel[unit]) || record.intervalUnit}`
              }
              return `${record.schedule || ''}（单次）`
            }
          },
          {
            dataIndex: 'status',
            title: '状态',
            width: 90,
            customRender: ({ text }: CronRenderCell) => {
              const conf = CRON_STATUS_TAG_LABEL[text] || { label: text, color: 'default' }
              return <Tag color={conf.color}>{conf.labelKey ? t(conf.labelKey) : conf.label}</Tag>
            }
          },
          {
            dataIndex: 'progress',
            title: '当前进度',
            minWidth: 230,
            customRender: ({ record }: CronRenderCell) => record.progress || '-'
          },
          {
            dataIndex: 'nextRunAt',
            title: '下次执行',
            width: 160,
            customRender: ({ text }: CronRenderCell) => formatDate(text) || '-'
          },
          {
            dataIndex: 'lastRunAt',
            title: '上次执行',
            width: 160,
            customRender: ({ text }: CronRenderCell) => formatDate(text) || '-'
          },
          {
            dataIndex: 'successRate',
            title: '成功率',
            width: 90,
            customRender: ({ record }: CronRenderCell) => {
              if (!record.runCount) return '-'
              return `${((record.successCount / record.runCount) * 100).toFixed(1)}%`
            }
          },
          {
            dataIndex: 'actions',
            title: '操作',
            width: 260,
            fixed: 'right',
            customRender: ({ record }: CronRenderCell) =>
              useTableAction({
                list: [
                  { title: '日志', onClick: () => handleView(record) },
                  { title: '编辑', onClick: () => handleEdit(record) },
                  record.enabled
                    ? { title: '停止', type: 'danger', onClick: () => handleStop(record) }
                    : { title: '启动', onClick: () => handleStart(record) },
                  { title: '执行', onClick: () => handleExecute(record) },
                  { title: '删除', type: 'danger', onClick: () => handleDelete(record) }
                ]
              })
          }
        ]
      }
    })

    // ---- 渲染：表格 + 新建/编辑表单弹层 + 详情弹层 ----
    return () => (
      <div class="cron-job-list">
        <Table />

        {showForm.value && (
          <JobForm
            job={currentJob.value}
            jobTypes={jobTypes.value}
            onClose={(changed?: boolean) => {
              showForm.value = false
              currentJob.value = null
              if (changed) refresh()
            }}
          />
        )}

        {showDetail.value && currentJob.value && (
          <JobDetail
            jobId={currentJob.value.id}
            onClose={() => {
              showDetail.value = false
              currentJob.value = null
              refresh()
            }}
          />
        )}
      </div>
    )
  }
})
