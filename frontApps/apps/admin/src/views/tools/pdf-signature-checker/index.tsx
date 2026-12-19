import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import { formatFileSize } from '@pkg/utils'
import '@/components/ToolPageShell/toolPlain.scss'

export const routeMeta: RouteMeta = {
  title: 'PDF 电子签名检查',
  description: '检查 PDF 是否含数字签名结构（/SigFlags、/ByteRange、证书链标记），不做密码学验证。',
  keywords: ['pdf', '签名', '数字签名', '验签'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface CheckResult {
  fileName: string
  size: number
  hasSignatureFlag: boolean
  hasByteRange: boolean
  hasCertificate: boolean
  signatureCount: number
}

/**
 * PDF 签名检查（W5）：本地解析原始字节中的签名结构标记（诚实降级：
 * 只判断「有签名结构」，不做证书链/摘要完整性的密码学验证）。
 */
export default defineComponent({
  name: 'ToolsPdfSignatureChecker',
  setup() {
    // ---- 检查状态：结果 / 错误 / 忙碌态 ----
    const { t } = useI18n()
    const result = ref<CheckResult | null>(null)
    const error = ref('')
    const busy = ref(false)

    // ---- 检查流程：读 PDF 解析签名字段 → 结论判定 ----
    const handleFile = async (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      if (!/\.pdf$/i.test(file.name)) {
        error.value = t('tools.ui.pdfSelectFile')
        result.value = null
        return
      }
      error.value = ''
      busy.value = true
      try {
        const text = await file.text() // PDF 结构标记均为 ASCII，按文本扫
        result.value = {
          fileName: file.name,
          size: file.size,
          hasSignatureFlag: /\/SigFlags\b/.test(text),
          hasByteRange: /\/ByteRange\b/.test(text),
          hasCertificate: /\/Subtype\s*\/Widget|\/Cert\b|\/Contents\s*<|\/AP\b/.test(text),
          signatureCount: (text.match(/\/ByteRange\b/g) ?? []).length
        }
      } catch (e) {
        error.value = t('tools.ui.pdfParseFailed', { message: (e as Error).message })
      } finally {
        busy.value = false
      }
    }

    const verdict = () => {
      if (!result.value) return null
      const { hasSignatureFlag, hasByteRange } = result.value
      if (hasSignatureFlag && hasByteRange) return { color: 'green', text: t('tools.ui.pdfSignedAcrobat') }
      if (hasByteRange) return { color: 'orange', text: t('tools.ui.pdfByteRangeOnly') }
      return { color: 'red', text: t('tools.ui.pdfNoSignature') }
    }

    return () => (
      <ToolPageShell title={t('tools.item.pdf-signature-checker.title')} description={t('tools.item.pdf-signature-checker.desc')}>
        <div class="tool-plain__panel">
          <input type="file" class="csv-pane__file" accept=".pdf" onChange={handleFile} disabled={busy.value} />
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : result.value ? (
            <>
              <div class="tool-plain__controls">
                <Tag color={verdict()?.color}>{verdict()?.text}</Tag>
                <Tag>{t('tools.ui.pdfSignatureData', { count: result.value.signatureCount })}</Tag>
              </div>
              <div class="tool-plain__divider" />
              <div class="unit-pane__grid">
                {[
                  { label: t('tools.ui.pdfSigFlags'), value: result.value.hasSignatureFlag ? t('tools.ui.pdfPresent') : t('tools.ui.pdfAbsent') },
                  { label: t('tools.ui.pdfByteRange'), value: result.value.hasByteRange ? t('tools.ui.pdfPresent') : t('tools.ui.pdfAbsent') },
                  { label: t('tools.ui.pdfCertificate'), value: result.value.hasCertificate ? t('tools.ui.pdfPresent') : t('tools.ui.pdfAbsent') },
                  { label: t('tools.ui.pdfFileSize'), value: formatFileSize(result.value.size) }
                ].map((row) => (
                  <div key={row.label} class="unit-pane__row-static unit-pane__row--wide">
                    <span class="unit-pane__row-name">{row.label}</span>
                    <span class="unit-pane__row-value">{row.value}</span>
                  </div>
                ))}
              </div>
              <p class="tool-plain__label">
                {t('tools.ui.pdfNote')}
              </p>
            </>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.pdfHint')}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
