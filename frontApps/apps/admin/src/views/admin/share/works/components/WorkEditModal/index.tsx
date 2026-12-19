/**
 * WorkEditModal - 作品编辑弹窗
 *
 * 字段：标题（必填）/ 类型（kind）/ 显示状态（0 显示 / 1 隐藏）。
 * canonicalKey 只读展示：身份一致性由重匹配系统维护，不开放编辑。
 * 保存走 api 层 reqToast（失败 toast 后端 msg 并 resolve null），判空保持弹窗打开。
 */
import { defineComponent, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Select, message } from '@pkg/ui'
import {
  adminUpdateWork,
  type ShareWorkAdminRow,
  type ShareWorkAdminUpdateInput
} from '@/api/share'
import { KIND_TAG_OPTIONS, translateOptions } from '@/constants/share'

export default defineComponent({
  name: 'AdminShareWorkEditModal',
  props: {
    work: { type: Object as () => ShareWorkAdminRow, required: true }
  },
  emits: ['success', 'close'],
  setup(props, { emit }) {
    const { t } = useI18n()
    // ---- 表单状态：保存态 + 可编辑字段（标题/类型/显示状态；canonicalKey 只读） ----
    const saving = ref(false)
    const form = reactive({
      title: props.work.title ?? '',
      kind: props.work.kind ?? 'other',
      status: props.work.status ?? 0
    })

    // ---- 保存：标题校验 → 调更新接口 → 成功提示并通知宿主刷新/关闭 ----
    const handleSave = async () => {
      if (!form.title.trim()) {
        message.warning(t('shareAdmin.work.titleRequired'))
        return
      }
      saving.value = true
      try {
        const payload: ShareWorkAdminUpdateInput = {
          title: form.title.trim(),
          kind: form.kind,
          status: form.status
        }
        const res = await adminUpdateWork(props.work.id, payload)
        if (!res) return
        message.success(t('shareAdmin.work.saveOk'))
        emit('success')
        emit('close')
      } finally {
        saving.value = false
      }
    }

    // ---- 渲染：编辑字段网格 + 底部取消/保存 ----
    return () => (
      <div class="admin-share-works-edit">
        <div class="admin-share-works-edit__grid">
          <label class="admin-share-works-field admin-share-works-field--full">
            <span class="admin-share-works-field__label">{t('shareAdmin.work.fieldTitle')}</span>
            <Input
              value={form.title}
              onUpdate:value={(v: string) => (form.title = v)}
              placeholder={t('shareAdmin.work.fieldTitlePh')}
              maxlength={200}
            />
          </label>
          <label class="admin-share-works-field">
            <span class="admin-share-works-field__label">{t('shareAdmin.work.fieldKind')}</span>
            <Select
              modelValue={form.kind}
              onUpdate:modelValue={(v: string) => (form.kind = v)}
              options={translateOptions(KIND_TAG_OPTIONS, t)}
            />
          </label>
          <label class="admin-share-works-field">
            <span class="admin-share-works-field__label">{t('shareAdmin.work.fieldStatus')}</span>
            <Select
              modelValue={form.status}
              onUpdate:modelValue={(v: number) => (form.status = v)}
              options={[
                { label: t('shareAdmin.work.statusShow'), value: 0 },
                { label: t('shareAdmin.work.statusHidden'), value: 1 }
              ]}
            />
          </label>
          <div class="admin-share-works-field admin-share-works-field--full">
            <span class="admin-share-works-field__label">{t('shareAdmin.work.fieldKey')}</span>
            <Input value={props.work.canonicalKey} readonly />
          </div>
        </div>
        <div class="admin-share-works-edit__footer">
          <Button onClick={() => emit('close')}>{t('core.confirm.cancel')}</Button>
          <Button type="primary" loading={saving.value} disabled={!form.title.trim()} onClick={handleSave}>
            {t('shareAdmin.work.save')}
          </Button>
        </div>
      </div>
    )
  }
})
