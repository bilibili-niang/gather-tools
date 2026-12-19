/**
 * ExcelImportModal - Excel 资源清单导入弹窗
 *
 * 流程：选择 .xlsx → 调预览接口（解析+洗净+查重统计）→ 展示统计与样例 →
 * 确认后 emit('confirm', file)，由宿主（分享管理列表页）持有 useShareAsyncJob
 * 执行导入并接收 WS 进度——任务生命周期挂宿主，弹窗关闭不影响进度推送。
 * 需求：.docs/09-28/Excel导入资源功能需求.md
 */

import { defineComponent, ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, message } from '@pkg/ui'
import { adminImportExcelPreview, type ExcelImportPreviewData } from '@/api/share'
import './index.scss'

const MAX_FILE_BYTES = 10 * 1024 * 1024

export default defineComponent({
  name: 'ExcelImportModal',
  emits: ['confirm', 'close'],
  setup(_, { emit }) {
    const { t } = useI18n()
    // ---- 弹窗状态：选中文件 / 预览数据 / 预览中 / 错误 / 拖拽态 / 文件输入框引用 ----
    const file = ref<File | null>(null)
    const preview = ref<ExcelImportPreviewData | null>(null)
    const previewing = ref(false)
    const errorMsg = ref('')
    const dragging = ref(false)
    let fileInput: HTMLInputElement | null = null

    // 可导入 = 预览成功且解析出有效行
    const canImport = computed(() => Boolean(preview.value && preview.value.parsed > 0))

    // ---- 预览：调接口解析 + 洗净 + 查重统计，结果写入 preview ----
    const loadPreview = async (f: File) => {
      previewing.value = true
      errorMsg.value = ''
      preview.value = null
      try {
        const res = await adminImportExcelPreview(f)
        if (res?.isSuccess()) {
          preview.value = res.getData()
        } else {
          // 失败已由 api 层 reqToast toast 后端 msg（api 已 resolve null，catch 不可达），此处仅内联占位
          errorMsg.value = t('shareAdmin.excel.previewFail')
        }
      } finally {
        previewing.value = false
      }
    }

    // ---- 文件接收：校验 .xlsx 与大小 → 触发预览（点击选择 / 拖拽两条入口共用） ----
    const acceptFile = (raw: File | undefined | null) => {
      if (!raw) return
      if (!/\.xlsx$/i.test(raw.name)) {
        message.warning(t('shareAdmin.excel.onlyXlsx'))
        return
      }
      if (raw.size > MAX_FILE_BYTES) {
        message.warning(t('shareAdmin.excel.tooLarge'))
        return
      }
      file.value = raw
      void loadPreview(raw)
    }

    const onInputChange = (e: Event) => {
      const input = e.target as HTMLInputElement
      acceptFile(input.files?.[0])
      // 允许重复选择同一文件
      input.value = ''
    }

    const onDrop = (e: DragEvent) => {
      dragging.value = false
      acceptFile(e.dataTransfer?.files?.[0])
    }

    const handleConfirm = () => {
      if (!file.value || !canImport.value) return
      const picked = file.value
      emit('confirm', picked)
    }

    const statusLabel = (status: number) =>
      status === 0 ? t('shareAdmin.excel.linkValid') : t('shareAdmin.excel.linkInvalid')

    return () => (
      <div class="admin-excel-import">
        <input
          ref={(el) => { fileInput = el as HTMLInputElement | null }}
          type="file"
          accept=".xlsx"
          class="admin-excel-import__input"
          onChange={onInputChange}
        />
        {!file.value ? (
          <div
            class={['admin-excel-import__dropzone', { 'admin-excel-import__dropzone--dragging': dragging.value }]}
            onClick={() => fileInput?.click()}
            onDragover={(e: DragEvent) => { e.preventDefault(); dragging.value = true }}
            onDragleave={() => { dragging.value = false }}
            onDrop={onDrop}
          >
            <div class="admin-excel-import__dropzone-title">{t('shareAdmin.excel.dropzoneTitle')}</div>
            <div class="admin-excel-import__dropzone-hint">{t('shareAdmin.excel.dropzoneHint')}</div>
          </div>
        ) : (
          <div class="admin-excel-import__file">
            <span class="admin-excel-import__file-name">{file.value.name}</span>
            <Button type="link" size="small" onClick={() => fileInput?.click()}>{t('shareAdmin.excel.reselect')}</Button>
          </div>
        )}

        {previewing.value && <div class="admin-excel-import__loading">{t('shareAdmin.excel.parsing')}</div>}

        {errorMsg.value && <div class="admin-excel-import__error">{errorMsg.value}</div>}

        {preview.value && (
          <div class="admin-excel-import__report">
            <div class="admin-excel-import__summary">
              <span class="admin-excel-import__count">
                {t('shareAdmin.excel.importable', { n: preview.value.parsed })}
              </span>
              <span class="admin-excel-import__meta">
                {t('shareAdmin.excel.rowsSheets', { rows: preview.value.totalRows, sheets: preview.value.sheetCount })}
              </span>
            </div>
            <div class="admin-excel-import__skipped">
              <span>{t('shareAdmin.excel.skipPlaceholder')} {preview.value.skipped.placeholder}</span>
              <span>{t('shareAdmin.excel.skipEmpty')} {preview.value.skipped.empty}</span>
              <span>{t('shareAdmin.excel.skipInvalid')} {preview.value.skipped.invalidUrl}</span>
              <span>{t('shareAdmin.excel.skipFileDup')} {preview.value.skipped.fileDup}</span>
              <span>{t('shareAdmin.excel.skipDbExists')} {preview.value.skipped.dbExists}</span>
            </div>
            {preview.value.samples.length > 0 && (
              <table class="admin-excel-import__table">
                <thead>
                  <tr>
                    <th>{t('shareAdmin.excel.thTitle')}</th>
                    <th>{t('shareAdmin.excel.thPlatform')}</th>
                    <th>{t('shareAdmin.excel.thStatus')}</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.value.samples.slice(0, 5).map((s) => (
                    <tr key={`${s.sheet}-${s.row}`}>
                      <td class="admin-excel-import__cell-title" title={s.title}>{s.title}</td>
                      <td>{s.platform}</td>
                      <td>
                        <span class={['admin-excel-import__status', s.status === 0 ? 'admin-excel-import__status--ok' : 'admin-excel-import__status--off']}>
                          {statusLabel(s.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Button type="primary" block disabled={!canImport.value} onClick={handleConfirm}>
              {canImport.value
                ? t('shareAdmin.excel.startImport', { n: preview.value.parsed })
                : t('shareAdmin.excel.nothing')}
            </Button>
          </div>
        )}
      </div>
    )
  }
})
