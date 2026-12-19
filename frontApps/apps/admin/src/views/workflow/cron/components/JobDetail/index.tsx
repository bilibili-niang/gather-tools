/**
 * 定时任务详情弹层（详情 + 执行统计 + 执行日志）
 *
 * 日志列表按 use-search-table-modal 范式：useModal 承载 + useSearchTable 托管分页
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §7.3
 */
import { defineComponent, onMounted, ref, type PropType } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Spin, Tag } from '@pkg/ui'
import type { TableProps } from '@pkg/ui'
import { useModal, useSearchTable, formatDate } from '@pkg/core'
import { getCronJob, getCronJobStats, type CronJob, type CronLog, type JobStats } from '@/api/cron'
import { CRON_STATUS_TAG_LABEL, CRON_LOG_STATUS_TAG_LABEL } from '@/constants/cron'

const TRIGGER_LABEL: Record<string, string> = {
  scheduled: '定时',
  manual: '手动'
}

/** 列定义类型：记录类型锚定 CronLog、排除分组列（fork antd ColumnType，见 vc-table/interface.ts） */
type LogColumn = Exclude<Exclude<TableProps<CronLog>['columns'], undefined>[number], { children?: unknown }>
/** 列 customRender 回调参数：从 antd 真实签名提取（text 在 fork 声明中即为 any，如实保留） */
type LogRenderCell = Parameters<NonNullable<LogColumn['customRender']>>[0]
/** onInterceptRequest 参数最小类型：RequestParams 未从 @pkg/core 包根导出，按本页筛选键声明（current/size 恒存在） */
interface LogSearchParams {
  current: number
  size: number
  status?: string
}

const formatTime = (value: string | null | undefined) => (value ? formatDate(value) : '-')

export default defineComponent({
  name: 'CronJobDetail',
  props: {
    jobId: { type: String, required: true },
    onClose: { type: Function as PropType<() => void>, required: true }
  },
  setup(props) {
    // ---- 状态：任务详情 / 执行统计 / 加载态 ----
    const { t } = useI18n();
    const job = ref<CronJob | null>(null)
    const stats = ref<JobStats | null>(null)
    const loading = ref(false)

    // ---- 数据加载：详情 + 统计并行拉取 ----
    const fetchData = async () => {
      loading.value = true
      try {
        const [jobRes, statsRes] = await Promise.all([
          getCronJob(props.jobId),
          getCronJobStats(props.jobId)
        ])
        job.value = jobRes?.getData() ?? null
        stats.value = statsRes?.getData() ?? null
      } finally {
        loading.value = false
      }
    }

    onMounted(fetchData)

    // ---- 执行日志弹层：useModal + useSearchTable（skill 范式） ----
    let logModal: { close?: () => void } | null = null
    const openLogs = () => {
      const { Table } = useSearchTable({
        key: `cron-job-logs-${props.jobId}`,
        requestURL: `/api/cron/jobs/${props.jobId}/logs`,
        filter: {
          list: [
            {
              key: 'status',
              label: '状态',
              type: 'select',
              fixed: true,
              flex: 4,
              config: {
                options: [
                  { value: '', label: '全部' },
                  { value: 'running', label: '执行中' },
                  { value: 'success', label: '成功' },
                  { value: 'failed', label: '失败' },
                  { value: 'timeout', label: '超时' }
                ]
              }
            }
          ]
        },
        onInterceptRequest: (params: LogSearchParams) => ({
          current: params.current,
          size: params.size,
          status: params.status || undefined
        }),
        table: {
          columns: [
            {
              dataIndex: 'status',
              title: '状态',
              width: 80,
              customRender: ({ text }: LogRenderCell) => {
                const conf = CRON_LOG_STATUS_TAG_LABEL[text] || { label: text, color: 'default' }
                return <Tag color={conf.color}>{conf.labelKey ? t(conf.labelKey) : conf.label}</Tag>
              }
            },
            {
              dataIndex: 'triggerType',
              title: '触发',
              width: 70,
              customRender: ({ text }: LogRenderCell) => TRIGGER_LABEL[text] || text || '-'
            },
            {
              dataIndex: 'message',
              title: '消息',
              minWidth: 220,
              customRender: ({ record }: LogRenderCell) => (
                <span class="cron-job-detail__log-message" title={record.errorMessage || record.message || ''}>
                  {record.errorMessage || record.message || '-'}
                </span>
              )
            },
            {
              dataIndex: 'duration',
              title: '耗时',
              width: 80,
              customRender: ({ text }: LogRenderCell) => (text !== null && text !== undefined ? `${text}s` : '-')
            },
            {
              dataIndex: 'createdAt',
              title: '开始时间',
              width: 150,
              customRender: ({ text }: LogRenderCell) => formatTime(text)
            }
          ]
        }
      })

      logModal = useModal({
        title: `执行日志 - ${job.value?.name || ''}`,
        width: 860,
        content: Table,
        actions: () => (
          <Button onClick={() => logModal?.close?.()}>{t("common.close")}</Button>
        )
      })
    }

    // ---- 渲染辅助：统计项 / 明细项 ----
    const renderStatItem = (label: string, value: any) => (
      <div class="cron-job-detail__stat-item">
        <span class="cron-job-detail__stat-value">{value}</span>
        <span class="cron-job-detail__stat-label">{label}</span>
      </div>
    )

    const renderDetailItem = (label: string, value: any) => (
      <div class="cron-job-detail__item">
        <span class="cron-job-detail__item-label">{label}</span>
        <span class="cron-job-detail__item-value">{value}</span>
      </div>
    )

    // ---- 主详情弹层：基本信息 / 执行统计 / 任务配置 + 底部操作 ----
    let modal: { close?: () => void } | null = null
    modal = useModal({
      title: '任务详情',
      width: 720,
      rootClassName: 'cron-job-detail-modal',
      afterClose: () => props.onClose(),
      content: () => (
        <Spin spinning={loading.value}>
          {job.value ? (
            <div class="cron-job-detail">
              <section class="cron-job-detail__section">
                <h4 class="cron-job-detail__section-title">{t("workflow.detail.secBase")}</h4>
                {renderDetailItem('任务名称', job.value.name)}
                {renderDetailItem('任务类型', job.value.type)}
                {renderDetailItem('描述', job.value.description || '-')}
                {renderDetailItem(
                  '状态',
                  (() => {
                    const conf = CRON_STATUS_TAG_LABEL[job.value.status] || { label: job.value.status, color: 'default' }
                    return <Tag color={conf.color}>{conf.labelKey ? t(conf.labelKey) : conf.label}</Tag>
                  })()
                )}
                {renderDetailItem(
                  '调度规则',
                  job.value.scheduleType === 'cron'
                    ? job.value.schedule
                    : job.value.scheduleType === 'interval'
                      ? `每 ${job.value.intervalValue} ${job.value.intervalUnit}`
                      : `${job.value.schedule}（单次）`
                )}
                {renderDetailItem(
                  '随机延迟',
                  job.value.randomDelayMax > 0
                    ? `${job.value.randomDelayMin} ~ ${job.value.randomDelayMax} 分钟`
                    : '无'
                )}
                {renderDetailItem('下次执行', formatTime(job.value.nextRunAt))}
                {renderDetailItem('上次执行', formatTime(job.value.lastRunAt))}
                {renderDetailItem('上次结果', job.value.lastRunMessage || '-')}
              </section>

              <section class="cron-job-detail__section">
                <h4 class="cron-job-detail__section-title">{t("workflow.detail.secStats")}</h4>
                {stats.value ? (
                  <div class="cron-job-detail__stats">
                    {renderStatItem('执行次数', stats.value.totalRuns)}
                    {renderStatItem('成功率', `${stats.value.successRate}%`)}
                    {renderStatItem('平均耗时', `${stats.value.avgDuration}s`)}
                    {renderStatItem('累计链接', stats.value.totalLinks)}
                  </div>
                ) : (
                  <span>{t("workflow.detail.noStats")}</span>
                )}
              </section>

              <section class="cron-job-detail__section">
                <h4 class="cron-job-detail__section-title">{t("workflow.detail.secCfg")}</h4>
                <pre class="cron-job-detail__config">{JSON.stringify(job.value.config, null, 2)}</pre>
              </section>
            </div>
          ) : (
            <div class="cron-job-detail__placeholder" />
          )}
        </Spin>
      ),
      actions: () => (
        <div class="cron-job-detail__actions">
          <Button type="primary" onClick={openLogs}>
            {t("workflow.detail.openLogs")}
          </Button>
          <Button onClick={() => modal?.close?.()}>{t("common.close")}</Button>
        </div>
      )
    })

    return () => null
  }
})
