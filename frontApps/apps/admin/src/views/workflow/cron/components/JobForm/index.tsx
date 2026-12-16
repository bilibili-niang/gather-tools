/**
 * 定时任务表单弹层（新建 / 编辑）
 *
 * - 通用调度字段：名称/类型/调度规则（cron | interval | once）/随机延迟/启用
 * - 任务配置：按所选类型的 configSchema 动态渲染（string/number/boolean/select/textarea）
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §7.3
 */
import { defineComponent, reactive, ref, type PropType } from 'vue'
import { useI18n } from "vue-i18n";
import dayjs from 'dayjs'
import { Button, DatePicker, Input, InputNumber, Radio, Select, Switch, Tag, message } from '@pkg/ui'
import { useModal, formatDate } from '@pkg/core'
import { listWorkflowDefinitions, type WorkflowDefinitionRow } from '@/api/workflow'
import {
  createCronJob,
  updateCronJob,
  type CronJob,
  type JobType,
  type ConfigField
} from '@/api/cron'
import { CRON_PRESETS, getNextRun, validateCronExpression } from './cronUtils'

const SCHEDULE_TYPE_OPTIONS = [
  { value: 'cron', label: 'Cron 表达式' },
  { value: 'interval', label: '固定间隔' },
  { value: 'once', label: '单次执行' }
]

const INTERVAL_UNIT_OPTIONS = [
  { value: 'minute', label: '分钟' },
  { value: 'hour', label: '小时' },
  { value: 'day', label: '天' }
]

/** 手动模式可选类型（workflowTrigger 有专属「从工作流添加」入口，裸填 id 易错，不再混入类型下拉） */
const manualJobTypes = (jobTypes: JobType[]) => jobTypes.filter(t => t.type !== 'workflowTrigger')
const defaultManualType = (jobTypes: JobType[]) => manualJobTypes(jobTypes)[0]?.type ?? ''

export default defineComponent({
  name: 'CronJobForm',
  props: {
    job: { type: Object as () => CronJob | null, default: null },
    jobTypes: { type: Array as () => JobType[], default: () => [] },
    onClose: { type: Function as PropType<(changed?: boolean) => void>, required: true }
  },
  setup(props) {
    const { t } = useI18n();
    const editing = !!props.job
    const state = reactive({
      name: props.job?.name || '',
      description: props.job?.description || '',
      type: props.job?.type || defaultManualType(props.jobTypes),
      scheduleType: props.job?.scheduleType || 'cron',
      schedule: props.job?.schedule || '',
      intervalValue: props.job?.intervalValue ?? 30,
      intervalUnit: props.job?.intervalUnit || 'minute',
      randomDelayMin: props.job?.randomDelayMin ?? 0,
      randomDelayMax: props.job?.randomDelayMax ?? 0,
      enabled: props.job?.enabled ?? true,
      config: { ...(props.job?.config || {}) } as Record<string, any>,
      submitting: false
    })

    /** 单次执行时间（once 专用；编辑时从库里存的 ISO 字符串还原） */
    const initialOnce = props.job?.scheduleType === 'once' && props.job?.schedule && dayjs(props.job.schedule).isValid()
      ? dayjs(props.job.schedule)
      : null
    const onceTime = ref<dayjs.Dayjs | null>(initialOnce)

    /** cron 表达式即时反馈（防抖 300ms：非法提示 + 下次执行时间预览） */
    const cronError = ref('')
    const nextRunText = ref('')
    let previewTimer: ReturnType<typeof setTimeout> | null = null
    const updateCronFeedback = () => {
      if (previewTimer) clearTimeout(previewTimer)
      previewTimer = setTimeout(() => {
        const expr = state.schedule.trim()
        if (state.scheduleType !== 'cron' || !expr) {
          cronError.value = ''
          nextRunText.value = ''
          return
        }
        if (!validateCronExpression(expr)) {
          cronError.value = '表达式非法：需 5 个字段（分 时 日 月 周），支持 * 、a-b 范围、a,b,c 列表、*/n 步进'
          nextRunText.value = ''
          return
        }
        cronError.value = ''
        const next = getNextRun(expr)
        nextRunText.value = next ? `下次执行：${formatDate(next, 'YYYY-MM-DD HH:mm')}` : '该表达式在一年内没有执行时间'
      }, 300)
    }
    if (state.scheduleType === 'cron' && state.schedule) updateCronFeedback()

    /** 切换调度类型时重置 cron 反馈 */
    const handleScheduleTypeChange = () => updateCronFeedback()

    /** 切换任务类型时，config 重置为新类型的默认值 */
    const handleTypeChange = (type: string) => {
      state.type = type
      const jobType = props.jobTypes.find(t => t.type === type)
      const defaults: Record<string, any> = {}
      jobType?.configSchema.fields.forEach(field => {
        if (field.default !== undefined) defaults[field.key] = field.default
      })
      state.config = defaults
    }

    // ========== 任务来源（手动添加 / 从工作流添加，2026-10-23） ==========
    // 后端已有 workflowTrigger 任务类型（cron/jobs/workflowTrigger.job.ts，config 只需 definitionId），
    // 这里只是把「选类型 → 手填数字 id」升级成「切换来源 → 下拉选工作流」。
    const sourceMode = ref<'manual' | 'workflow'>(props.job?.type === 'workflowTrigger' ? 'workflow' : 'manual')
    const workflowOptions = ref<WorkflowDefinitionRow[]>([])
    const workflowLoading = ref(false)
    let workflowLoaded = false
    /** 记录自动填充过的任务名：用户没改过名时，切换工作流跟随更新 */
    let autoJobName = ''

    const ensureWorkflowOptions = async () => {
      if (workflowLoaded || workflowLoading.value) return
      workflowLoading.value = true
      try {
        const res = await listWorkflowDefinitions({ current: 1, size: 200 })
        if (res?.isSuccess()) {
          // getData() 类型为 PaginationData | null，成功链路下仍需判空收窄
          const data = res.getData()
          if (data) {
            workflowOptions.value = data.records
            workflowLoaded = true
          }
        }
      } finally {
        workflowLoading.value = false
      }
    }

    /** 切换任务来源：workflow 模式锁定 workflowTrigger 类型并清空配置；切回手动恢复默认类型 */
    const applySourceMode = (mode: 'manual' | 'workflow') => {
      if (sourceMode.value === mode) return
      sourceMode.value = mode
      if (mode === 'workflow') {
        state.type = 'workflowTrigger'
        state.config = {}
        void ensureWorkflowOptions()
      } else {
        autoJobName = ''
        handleTypeChange(defaultManualType(props.jobTypes))
      }
    }

    /** 选中工作流：写入 config.definitionId，名称为空（或仍是自动名）时自动带出 */
    const handleWorkflowSelect = (definitionId: number) => {
      state.config.definitionId = definitionId
      const def = workflowOptions.value.find(d => d.id === definitionId)
      if (!def) return
      const autoName = `工作流：${def.name}`
      if (!state.name.trim() || state.name === autoJobName) {
        state.name = autoName
        autoJobName = autoName
      }
    }

    // 编辑 workflowTrigger 任务时预加载工作流列表（下拉回显名称要用）
    if (sourceMode.value === 'workflow') void ensureWorkflowOptions()

    const currentJobType = () => props.jobTypes.find(t => t.type === state.type)

    const validate = (): string | null => {
      if (!state.name.trim()) return '请填写任务名称'
      if (sourceMode.value === 'workflow') {
        if (!state.config.definitionId) return '请选择要触发的工作流'
      } else {
        if (!state.type) return '请选择任务类型'
        const schema = currentJobType()?.configSchema
        if (schema) {
          for (const field of schema.fields) {
            const value = state.config[field.key]
            if (field.required && (value === undefined || value === null || value === '')) {
              return `请填写「${field.label}」`
            }
          }
        }
      }
      if (state.scheduleType === 'cron') {
        if (!state.schedule.trim()) return '请填写 Cron 表达式（5 个字段：分 时 日 月 周）'
        if (!validateCronExpression(state.schedule.trim())) {
          return 'Cron 表达式非法：需 5 个字段，支持 * 、a-b 范围、a,b,c 列表、*/n 步进，不支持秒'
        }
      }
      if (state.scheduleType === 'interval' && (!state.intervalValue || state.intervalValue < 1)) return '请填写有效的间隔值'
      if (state.scheduleType === 'once') {
        if (!onceTime.value) return '请选择执行时间'
        if (onceTime.value.isBefore(dayjs())) return '执行时间不能早于当前时间'
      }
      return null
    }

    const handleSubmit = async () => {
      const invalid = validate()
      if (invalid) {
        message.warning(invalid)
        return
      }

      const payload: any = {
        name: state.name.trim(),
        description: state.description.trim() || undefined,
        scheduleType: state.scheduleType,
        // once 存带时区的 ISO 字符串（后端 new Date() 解析无歧义）；interval 不存 schedule
        schedule:
          state.scheduleType === 'interval'
            ? undefined
            : state.scheduleType === 'once'
              ? onceTime.value?.toISOString()
              : state.schedule.trim(),
        intervalValue: state.scheduleType === 'interval' ? state.intervalValue : undefined,
        intervalUnit: state.scheduleType === 'interval' ? state.intervalUnit : undefined,
        randomDelayMin: state.randomDelayMin || 0,
        randomDelayMax: state.randomDelayMax || 0,
        config: state.config,
        enabled: state.enabled
      }

      state.submitting = true
      try {
        // api 带 reqToast：失败时已弹错误提示并 resolve null（不 reject），
        // 此处判空/失败提前返回保留弹窗与表单数据，成功才关闭并通知刷新
        const res = editing && props.job
          ? await updateCronJob(props.job.id, payload)
          : await createCronJob({ ...payload, type: state.type })
        if (!res?.isSuccess()) return
        modal?.close?.()
        props.onClose?.(true)
      } finally {
        state.submitting = false
      }
    }

    /** 按类型 configSchema 动态渲染任务配置字段（workflow 来源时渲染工作流选择器） */
    const renderConfigFields = () => {
      if (sourceMode.value === 'workflow') {
        return (
          <div class="cron-job-form__field">
            <label class="cron-job-form__label">
              {t("workflow.form.fWorkflow")}<span class="cron-job-form__required">*</span>
            </label>
            <Select
              class="cron-job-form__control"
              value={state.config.definitionId}
              loading={workflowLoading.value}
              showSearch
              optionFilterProp="label"
              placeholder="选择到点要触发的工作流"
              options={workflowOptions.value.map(d => ({
                value: d.id,
                label: `#${d.id} ${d.name}${d.enabled ? '' : '（已停用）'}`,
                disabled: !d.enabled
              }))}
              onChange={(v: number) => handleWorkflowSelect(v)}
            />
            <div class="cron-job-form__feedback">
              {t("workflow.form.wfHint")}
            </div>
          </div>
        )
      }
      const jobType = currentJobType()
      if (!jobType) return null
      return jobType.configSchema.fields.map((field: ConfigField) => (
        <div class="cron-job-form__field" key={field.key}>
          <label class="cron-job-form__label">
            {field.label}
            {field.required ? <span class="cron-job-form__required">*</span> : null}
          </label>
          {renderConfigField(field)}
        </div>
      ))
    }

    const renderConfigField = (field: ConfigField) => {
      const value = state.config[field.key]
      switch (field.type) {
        case 'number':
          return (
            <InputNumber
              class="cron-job-form__control"
              value={value ?? field.default}
              min={field.min}
              max={field.max}
              placeholder={field.placeholder}
              onUpdate:value={(v: any) => { state.config[field.key] = v }}
            />
          )
        case 'boolean':
          return (
            <Switch
              class="cron-job-form__control"
              checked={value ?? field.default ?? false}
              onUpdate:checked={(v: any) => { state.config[field.key] = v }}
            />
          )
        case 'select':
          return (
            <Select
              class="cron-job-form__control"
              v-model={state.config[field.key]}
              mode={field.multiple ? 'multiple' : undefined}
              options={field.options || []}
              placeholder={field.placeholder || '请选择'}
              allowClear
            />
          )
        case 'textarea':
          return (
            <Input
              class="cron-job-form__control"
              type="textarea"
              rows={3}
              modelValue={value ?? ''}
              placeholder={field.placeholder}
              onUpdate:modelValue={(v: any) => { state.config[field.key] = v }}
            />
          )
        default:
          return (
            <Input
              class="cron-job-form__control"
              modelValue={value ?? ''}
              placeholder={field.placeholder}
              onUpdate:modelValue={(v: any) => { state.config[field.key] = v }}
            />
          )
      }
    }

    let modal: { close?: () => void } | null = null
    modal = useModal({
      title: editing ? '编辑定时任务' : '新建定时任务',
      width: 620,
      rootClassName: 'cron-job-form-modal',
      afterClose: () => props.onClose?.(false),
      content: () => (
        <div class="cron-job-form">
          <div class="cron-job-form__field">
            <label class="cron-job-form__label">
              {t("workflow.form.fJobName")}<span class="cron-job-form__required">*</span>
            </label>
            <Input
              class="cron-job-form__control"
              modelValue={state.name}
              placeholder="如：网盘资源爬取"
              onUpdate:modelValue={(v: string) => { state.name = v }}
            />
          </div>

          {!editing && (
            <div class="cron-job-form__field">
              <label class="cron-job-form__label">{t("workflow.form.srcLabel")}</label>
              <Radio.Group
                value={sourceMode.value}
                onChange={(e: any) => applySourceMode(e.target.value as 'manual' | 'workflow')}
              >
                <Radio.Button value="manual">{t("workflow.form.srcManual")}</Radio.Button>
                <Radio.Button value="workflow">{t("workflow.form.srcWorkflow")}</Radio.Button>
              </Radio.Group>
            </div>
          )}

          {!editing && sourceMode.value === 'manual' && (
            <div class="cron-job-form__field">
              <label class="cron-job-form__label">
                {t("workflow.form.fJobType")}<span class="cron-job-form__required">*</span>
              </label>
              <Select
                class="cron-job-form__control"
                v-model={state.type}
                options={manualJobTypes(props.jobTypes).map(t => ({ value: t.type, label: `${t.name}（${t.type}）` }))}
                onChange={handleTypeChange}
              />
            </div>
          )}

          <div class="cron-job-form__field">
            <label class="cron-job-form__label">{t("workflow.form.fJobDesc")}</label>
            <Input
              class="cron-job-form__control"
              modelValue={state.description}
              placeholder="可选"
              onUpdate:modelValue={(v: string) => { state.description = v }}
            />
          </div>

          <div class="cron-job-form__row">
            <div class="cron-job-form__field">
              <label class="cron-job-form__label">{t("workflow.form.schedType")}</label>
              <Select
                class="cron-job-form__control"
                v-model={state.scheduleType}
                options={SCHEDULE_TYPE_OPTIONS}
                onChange={handleScheduleTypeChange}
              />
            </div>

            {state.scheduleType === 'interval' ? (
              <div class="cron-job-form__row cron-job-form__row--interval">
                <div class="cron-job-form__field">
                  <label class="cron-job-form__label">{t("workflow.form.fInterval")}</label>
                  <InputNumber
                    class="cron-job-form__control"
                    v-model={state.intervalValue}
                    min={1}
                  />
                </div>
                <div class="cron-job-form__field">
                  <label class="cron-job-form__label">{t("workflow.form.fUnit")}</label>
                  <Select
                    class="cron-job-form__control"
                    v-model={state.intervalUnit}
                    options={INTERVAL_UNIT_OPTIONS}
                  />
                </div>
              </div>
            ) : state.scheduleType === 'cron' ? (
              <div class="cron-job-form__field">
                <label class="cron-job-form__label">
                  {t("workflow.form.cronExpr")}
                  <span class="cron-job-form__required">*</span>
                </label>
                <Input
                  class="cron-job-form__control"
                  modelValue={state.schedule}
                  placeholder="如：0 9 * * *（每天 9 点）"
                  onUpdate:modelValue={(v: string) => { state.schedule = v; updateCronFeedback() }}
                />
                <div class="cron-job-form__presets">
                  {CRON_PRESETS.map((p) => (
                    <Tag
                      key={p.expr}
                      class="cron-job-form__preset"
                      onClick={() => { state.schedule = p.expr; updateCronFeedback() }}
                    >
                      {t(p.labelKey)}
                    </Tag>
                  ))}
                </div>
                {cronError.value ? (
                  <div class="cron-job-form__feedback cron-job-form__feedback--error">{cronError.value}</div>
                ) : nextRunText.value ? (
                  <div class="cron-job-form__feedback">{nextRunText.value}</div>
                ) : (
                  <div class="cron-job-form__feedback">{t("workflow.form.cronHint")}</div>
                )}
              </div>
            ) : (
              <div class="cron-job-form__field">
                <label class="cron-job-form__label">
                  {t("workflow.form.execTime")}
                  <span class="cron-job-form__required">*</span>
                </label>
                <DatePicker
                  class="cron-job-form__control"
                  showTime
                  format="YYYY-MM-DD HH:mm:ss"
                  placeholder="选择日期与时间"
                  value={onceTime.value}
                  disabledDate={(d: any) => !!d && d.isBefore(dayjs().startOf('day'))}
                  onChange={(d: any) => { onceTime.value = d }}
                />
                <div class="cron-job-form__feedback">{t("workflow.form.onceHint")}</div>
              </div>
            )}
          </div>

          <div class="cron-job-form__row">
            <div class="cron-job-form__field">
              <label class="cron-job-form__label">{t("workflow.form.delayMin")}</label>
              <InputNumber
                class="cron-job-form__control"
                v-model={state.randomDelayMin}
                min={0}
              />
            </div>
            <div class="cron-job-form__field">
              <label class="cron-job-form__label">{t("workflow.form.delayMax")}</label>
              <InputNumber
                class="cron-job-form__control"
                v-model={state.randomDelayMax}
                min={0}
              />
            </div>
          </div>

          <div class="cron-job-form__divider">
            <span>{t("workflow.form.taskCfg", { mode: sourceMode.value === 'workflow' ? t("workflow.form.modeWorkflow") : currentJobType()?.name || state.type })}</span>
          </div>

          {renderConfigFields()}

          <div class="cron-job-form__field cron-job-form__field--switch">
            <label class="cron-job-form__label">{t("workflow.form.enableNow")}</label>
            <Switch
              checked={state.enabled}
              onUpdate:checked={(v: any) => { state.enabled = v }}
            />
          </div>
        </div>
      ),
      actions: () => (
        <div class="cron-job-form__actions">
          <Button onClick={() => modal?.close?.()}>{t("core.confirm.cancel")}</Button>
          <Button type="primary" loading={state.submitting} onClick={handleSubmit}>
            {t("workflow.form.save")}
          </Button>
        </div>
      )
    })

    return () => null
  }
})
