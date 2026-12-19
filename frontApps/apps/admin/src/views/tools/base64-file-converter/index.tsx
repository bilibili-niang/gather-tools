import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { formatFileSize } from '@pkg/utils'
import { base64Decode, base64Encode } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: 'Base64 文件编码',
  description: '文件与 Base64 互转：文件转 Data URL/Base64，Base64 还原下载，全程本地。',
  keywords: ['base64', '文件', 'data url', '编码', '解码'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface LoadedFile {
  name: string
  size: number
  base64: string
}

/** 文件 ↔ Base64（W3）：读取用 FileReader，还原走 Blob 下载；数据不出浏览器 */
export default defineComponent({
  name: 'ToolsBase64FileConverter',
  setup() {
    // ---- 状态：已加载文件 / 解码输入 / 解码结果 / 错误态 ----
    const { t } = useI18n()
    const loaded = ref<LoadedFile | null>(null)
    const error = ref('')
    const decodeInput = ref('')
    const decodedInfo = ref<{ name: string; url: string } | null>(null)

    // ---- 交互：选文件 / 构建 DataURL / 尝试解码 ----
    const handleFile = (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      input.value = ''
      if (!file) return
      error.value = ''
      if (file.size > 5 * 1024 * 1024) {
        error.value = t('tools.ui.b64FileTooLarge')
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result ?? '')
        loaded.value = {
          name: file.name,
          size: file.size,
          base64: result.slice(result.indexOf(',') + 1)
        }
      }
      reader.onerror = () => (error.value = t('tools.ui.b64FileReadFailed'))
      reader.readAsDataURL(file)
    }

    const dataUrl = ref('')
    const buildDataUrl = () => {
      if (!loaded.value) return
      dataUrl.value = `data:application/octet-stream;base64,${loaded.value.base64}`
    }

    const tryDecode = () => {
      error.value = ''
      // blob URL 用后即弃：重建前先释放上一次，避免累积泄漏
      if (decodedInfo.value) URL.revokeObjectURL(decodedInfo.value.url)
      decodedInfo.value = null
      const raw = decodeInput.value.trim()
      if (!raw) return
      try {
        const bytes = base64Decode(raw)
        const blob = new Blob([bytes])
        decodedInfo.value = {
          name: `decoded-${Date.now()}.txt`,
          url: URL.createObjectURL(blob)
        }
      } catch (e) {
        error.value = t('tools.ui.b64FileDecodeFailed', { message: (e as Error).message })
      }
    }

    onBeforeUnmount(() => {
      if (decodedInfo.value) URL.revokeObjectURL(decodedInfo.value.url)
    })

    return () => (
      <ToolPageShell title={t('tools.item.base64-file-converter.title')} description={t('tools.item.base64-file-converter.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.b64FileToFile')}</span>
          <input type="file" class="csv-pane__file" onChange={handleFile} />
          {error.value ? <div class="transform-pane__error" role="alert">{error.value}</div> : null}
          {loaded.value ? (
            <>
              <div class="tool-plain__divider" />
              <p class="tool-plain__label">
                {loaded.value.name}（{formatFileSize(loaded.value.size)}）→ Base64 {loaded.value.base64.length.toLocaleString('zh-CN')} {t('tools.ui.b64FileChars')}
              </p>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={loaded.value.base64} readonly autoSize={{ minRows: 4, maxRows: 10 }} />
                <div class="tool-plain__actions">
                  <Button type="primary" onClick={() => copyText(loaded.value?.base64 ?? '', t('tools.ui.b64FileCopiedB64'))}>
                    {t('tools.ui.copyShort')}
                  </Button>
                  <Button onClick={buildDataUrl}>{t('tools.ui.b64FileGenDataUrl')}</Button>
                </div>
              </div>
              {dataUrl.value ? (
                <div class="tool-plain__result-row">
                  <Input value={dataUrl.value} readonly onChange={() => {}} />
                  <Button onClick={() => copyText(dataUrl.value, t('tools.ui.b64FileCopiedUrl'))}>{t('tools.ui.b64FileCopyUrl')}</Button>
                </div>
              ) : null}
            </>
          ) : null}
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.b64FileFromBase64')}</span>
          <div class="tool-plain__result-row">
            <Input
              value={decodeInput.value}
              placeholder={t('tools.ui.b64FilePaste')}
              onChange={(e: { target: { value: string } }) => (decodeInput.value = e.target.value)}
            />
            <Button onClick={tryDecode}>{t('tools.ui.b64FileRestore')}</Button>
          </div>
          {decodedInfo.value ? (
            <p class="tool-plain__label">
              <a href={decodedInfo.value.url} download={decodedInfo.value.name}>{t('tools.ui.b64FileDownload')}</a>{t('tools.ui.b64FileAsText')}
            </p>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
