/**
 * ItemEditModal - 条目编辑弹窗
 *
 * 字段：标题(必填)/类型(9 kind)/季号(≥0)/外部来源(下拉含 none)/外部 ID/年份/海报路径/
 * 类型标签(逗号分隔转数组)/简介(textarea)。
 * 409（同键冲突）后端约定文案「同键条目已存在，请改用合并」：
 * 失败由 api 层 reqToast 统一 toast 后端 msg 并返回 null（成功静默，成功提示由本组件补发），
 * 判空退出保持弹窗打开。
 */

import { defineComponent, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber, Select, message } from '@pkg/ui'
import {
  adminUpdateShareItem,
  type ShareItemAdminRow,
  type ShareItemAdminUpdateInput
} from '@/api/share'
import { KIND_TAG_OPTIONS, ITEM_EXTERNAL_SOURCE_TAG_OPTIONS, translateOptions } from '@/constants/share'

export default defineComponent({
  name: 'AdminShareItemEditModal',
  props: {
    item: { type: Object as () => ShareItemAdminRow, required: true }
  },
  emits: ['success', 'close'],
  setup(props, { emit }) {
    // ---- 表单状态：保存态 / 编辑字段（由 props.item 回填）----
    const { t } = useI18n()
    const saving = ref(false)

    // 表单初值取列表行；externalSource 为 null（标题键条目）时下拉显示「无」
    const form = reactive({
      title: props.item.title ?? '',
      kind: props.item.kind ?? 'other',
      seasonNumber: props.item.seasonNumber ?? 0,
      externalSource: props.item.externalSource ?? 'none',
      externalId: props.item.externalId ?? '',
      year: props.item.year,
      posterPath: props.item.posterPath ?? '',
      overview: props.item.overview ?? '',
      // genres 数组 ↔ 逗号分隔文本（编辑用）
      genresText: (props.item.genres ?? []).join(', ')
    })

    // ---- 保存：提交编辑字段并通知父组件刷新 ----
    const handleSave = async () => {
      if (!form.title.trim()) {
        message.warning(t('shareAdmin.item.titleRequired'))
        return
      }
      saving.value = true
      try {
        const payload: ShareItemAdminUpdateInput = {
          title: form.title.trim(),
          kind: form.kind,
          seasonNumber: form.seasonNumber ?? 0,
          // 「无」= 清除外部来源（标题键条目），传 null 与行结构 externalSource: string | null 对齐
          externalSource:
            form.externalSource && form.externalSource !== 'none' ? form.externalSource : null,
          externalId: form.externalId.trim() || null,
          year: form.year ?? null,
          posterPath: form.posterPath.trim() || null,
          overview: form.overview.trim() || null,
          // 逗号分隔输入转数组（兼容中文逗号；全空 = 清空类型标签）
          genres: form.genresText
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean)
        }
        // 失败已由 api 层 reqToast toast 后端 msg（含 409 同键冲突文案）并返回 null：判空保持弹窗打开；
        // api 层成功静默（showSuccess:false），成功提示在此补发
        const res = await adminUpdateShareItem(props.item.id, payload)
        if (!res) return
        message.success(t('shareAdmin.item.saveOk'))
        emit('success')
        emit('close')
      } finally {
        saving.value = false
      }
    }

    return () => (
      <div class="admin-share-items-edit">
        <div class="admin-share-items-edit__grid">
          <label class="admin-share-items-field admin-share-items-field--full">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldTitle')}</span>
            <Input
              value={form.title}
              onUpdate:value={(v: string) => (form.title = v)}
              placeholder={t('shareAdmin.item.fieldTitlePh')}
              maxlength={200}
            />
          </label>
          <label class="admin-share-items-field">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldKind')}</span>
            <Select
              modelValue={form.kind}
              onUpdate:modelValue={(v: string) => (form.kind = v)}
              options={translateOptions(KIND_TAG_OPTIONS, t)}
            />
          </label>
          <label class="admin-share-items-field">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldSeason')}</span>
            <InputNumber
              value={form.seasonNumber}
              onUpdate:value={(v: number | null) => (form.seasonNumber = v ?? 0)}
              min={0}
              precision={0}
              placeholder={t('shareAdmin.item.fieldSeasonPh')}
            />
          </label>
          <label class="admin-share-items-field">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldSource')}</span>
            <Select
              modelValue={form.externalSource}
              onUpdate:modelValue={(v: string) => (form.externalSource = v)}
              options={translateOptions(ITEM_EXTERNAL_SOURCE_TAG_OPTIONS, t)}
            />
          </label>
          <label class="admin-share-items-field">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldExtId')}</span>
            <Input
              value={form.externalId}
              onUpdate:value={(v: string) => (form.externalId = v)}
              placeholder={t('shareAdmin.item.fieldExtIdPh')}
            />
          </label>
          <label class="admin-share-items-field">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldYear')}</span>
            <InputNumber
              value={form.year}
              onUpdate:value={(v: number | null) => (form.year = v)}
              min={1900}
              max={2999}
              precision={0}
              placeholder={t('shareAdmin.item.fieldYearPh')}
            />
          </label>
          <label class="admin-share-items-field admin-share-items-field--full">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldPoster')}</span>
            <Input
              value={form.posterPath}
              onUpdate:value={(v: string) => (form.posterPath = v)}
              placeholder={t('shareAdmin.item.fieldPosterPh')}
            />
          </label>
          <label class="admin-share-items-field admin-share-items-field--full">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldTags')}</span>
            <Input
              value={form.genresText}
              onUpdate:value={(v: string) => (form.genresText = v)}
              placeholder={t('shareAdmin.item.fieldTagsPh')}
            />
          </label>
          <label class="admin-share-items-field admin-share-items-field--full">
            <span class="admin-share-items-field__label">{t('shareAdmin.item.fieldOverview')}</span>
            <Input
              type="textarea"
              rows={3}
              value={form.overview}
              onUpdate:value={(v: string) => (form.overview = v)}
              placeholder={t('shareAdmin.item.fieldOverviewPh')}
            />
          </label>
        </div>
        <div class="admin-share-items-edit__footer">
          <Button onClick={() => emit('close')}>{t('core.confirm.cancel')}</Button>
          <Button type="primary" loading={saving.value} disabled={!form.title.trim()} onClick={handleSave}>
            {t('shareAdmin.item.save')}
          </Button>
        </div>
      </div>
    )
  }
})
