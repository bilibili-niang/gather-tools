import './index.scss'
import { defineComponent, onMounted, ref } from 'vue'
import { Button, Select, Input, Modal, message } from '@pkg/ui'
import { $resumeDeliverList, $resumeDeliverCreate, $resumeDeliverUpdate, $resumeDeliverDelete, $resumeList, formatDate } from '@pkg/core'
import { DELIVER_STATUS_LABELS, DELIVER_STATUS_VALUES } from '@zandian/contracts'

// 投递状态选项派生自 contracts 真源（总案 P3：删与后端双写的 STATUS_OPTIONS）
const STATUS_OPTIONS = DELIVER_STATUS_VALUES.map(value => ({ value, label: DELIVER_STATUS_LABELS[value] }))
const statusLabel = (v: number) => DELIVER_STATUS_LABELS[v as keyof typeof DELIVER_STATUS_LABELS] || '未知'

export default defineComponent({
  name: 'resume-deliver-page',
  setup() {
    const records = ref<any[]>([])
    const loading = ref(false)
    const statusFilter = ref<number | null>(null)
    const total = ref(0)

    // 新增弹窗
    const createModal = ref(false)
    const createCompany = ref('')
    const createPosition = ref('')
    const createResumeId = ref<string | undefined>()
    const resumeOptions = ref<Array<{ value: string; label: string }>>([])
    const creating = ref(false)

    const load = async () => {
      loading.value = true
      try {
        const params: any = { current: 1, size: 200 }
        if (statusFilter.value !== null) params.status = statusFilter.value
        const res: any = await $resumeDeliverList(params)
        if (!res?.success) {
          message.error(res?.msg || '加载失败')
          return
        }
        records.value = res.data.records
        total.value = res.data.total
      } finally {
        loading.value = false
      }
    }
    onMounted(load)

    const openCreate = async () => {
      createCompany.value = ''
      createPosition.value = ''
      // 简历下拉 (size 上限 100)
      const res: any = await $resumeList({ current: 1, size: 100 })
      resumeOptions.value = (res?.data?.records || []).map((r: any) => ({ value: String(r.id), label: r.title || '未命名简历' }))
      createResumeId.value = resumeOptions.value[0]?.value
      createModal.value = true
    }

    const onCreate = async () => {
      if (creating.value) return
      const company = createCompany.value.trim()
      if (!company) {
        message.warning('请填写公司名称')
        return
      }
      if (!createResumeId.value) {
        message.warning('请选择关联简历')
        return
      }
      creating.value = true
      try {
        const res: any = await $resumeDeliverCreate({ resumeId: createResumeId.value, company, position: createPosition.value.trim() || undefined })
        if (!res?.success) {
          message.error(res?.msg || '创建失败')
          return
        }
        createModal.value = false
        message.success('已添加投递记录')
        await load()
      } finally {
        creating.value = false
      }
    }

    const onStatusChange = async (record: any, status: number) => {
      if (status === record.status) return
      const res: any = await $resumeDeliverUpdate(record.id, { status })
      if (!res?.success) {
        message.error(res?.msg || '更新失败')
        return
      }
      message.success(`状态已更新为「${statusLabel(status)}」`)
      await load()
    }

    const onDelete = (record: any) => {
      Modal.confirm({
        title: '删除投递记录',
        maskClosable: false,
        autoFocusButton: 'cancel',
        okText: '删除',
        okType: 'danger',
        cancelText: '取消',
        content: `确定删除投递「${record.company}」的记录吗?`,
        onOk: async () => {
          const res: any = await $resumeDeliverDelete(record.id)
          if (!res?.success) {
            message.error(res?.msg || '删除失败')
            return
          }
          message.success('已删除')
          await load()
        }
      })
    }

    return () => (
      <div class="resume-deliver-page">
        <div class="resume-deliver-page__header">
          <Select
            modelValue={statusFilter.value}
            onUpdate:modelValue={(v: any) => { statusFilter.value = v === null || v === undefined || v === '' ? null : Number(v); load() }}
            options={[{ value: null, label: '全部状态' }, ...STATUS_OPTIONS.map(s => ({ value: s.value, label: s.label }))]}
            placeholder="全部状态"
            allowClear
            class="status-filter"
          />
          <Button color="primary" onClick={openCreate}>添加投递</Button>
        </div>
        <div class={{ 'resume-deliver-page__body': true, 'is-loading': loading.value }}>
          {records.value.length === 0 && !loading.value && (
            <div class="deliver-empty">还没有投递记录, 点右上角「添加投递」开始追踪</div>
          )}
          <div class="deliver-grid">
            {records.value.map(r => (
              <div class="deliver-card" key={r.id}>
                <div class="deliver-card__head">
                  <span class="company">{r.company}</span>
                  <span class={`status-tag status-${r.status}`}>{r.statusLabel}</span>
                </div>
                <div class="deliver-card__meta">
                  {r.position && <span>{r.position}</span>}
                  <span>简历: {r.resumeTitle}</span>
                  <span>更新: {formatDate(String(r.updatedAt || '').slice(0, 19).replace('T', ' '))}</span>
                </div>
                <div class="deliver-card__actions">
                  <Select
                    modelValue={r.status}
                    onUpdate:modelValue={(v: any) => onStatusChange(r, Number(v))}
                    options={STATUS_OPTIONS.map(s => ({ value: s.value, label: s.label }))}
                    class="status-select"
                    size="small"
                  />
                  <Button variant="text" onClick={() => onDelete(r)}>删除</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
        {createModal.value && (
          <div class="deliver-modal">
            <div class="modal-card">
              <div class="modal-title">添加投递记录</div>
              <div class="modal-body">
                <div class="field-block">
                  <div class="field-label">公司名称 *</div>
                  <Input modelValue={createCompany.value} onUpdate:modelValue={(v: any) => (createCompany.value = v)} placeholder="如: 字节跳动" maxLength={255} />
                </div>
                <div class="field-block">
                  <div class="field-label">岗位名称</div>
                  <Input modelValue={createPosition.value} onUpdate:modelValue={(v: any) => (createPosition.value = v)} placeholder="如: 前端开发工程师" maxLength={255} />
                </div>
                <div class="field-block">
                  <div class="field-label">关联简历 *</div>
                  <Select
                    modelValue={createResumeId.value}
                    onUpdate:modelValue={(v: any) => (createResumeId.value = v)}
                    options={resumeOptions.value}
                    placeholder="选择要投递的简历"
                  />
                </div>
              </div>
              <div class="modal-actions">
                <Button variant="text" onClick={() => (createModal.value = false)}>取消</Button>
                <Button color="primary" loading={creating.value} onClick={onCreate}>确定</Button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }
})
