import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Select, TabPane, Tabs } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { downloadText } from '../utils/download'
import { parseCsv, recordsToMarkdownTable } from '../utils/jsonTools'

export const routeMeta: RouteMeta = {
  title: 'CSV 工具箱',
  description: 'CSV 预览、转 JSON / Markdown、GBK 系编码转 UTF-8、大文件按行分割。',
  keywords: ['csv', 'gbk', '编码转换', '分割', '表格'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const ENCODINGS = [
  { label: 'UTF-8', value: 'utf-8' },
  { label: 'GBK', value: 'gbk' },
  { label: 'GB18030', value: 'gb18030' },
  { label: 'Big5', value: 'big5' }
]

/**
 * CSV 工具箱（W2）：预览/转换 + 编码转换（浏览器原生 TextDecoder，GBK 系仅作源编码）+ 按行分割。
 * 纯本地处理，数据不出浏览器（FR-D8）。
 */
export default defineComponent({
  name: 'ToolsCsvTools',
  setup() {
    // ---- 输入状态：Tab / CSV 文本 / 转码与切片选项 ----
    const { t } = useI18n()
    const activeTab = ref('preview')

    // —— Tab 1：预览 / 转 JSON / 转 Markdown —— //
    const csvText = ref('名称,波次,依赖\ntime-calculator,1,A\nmortgage-calculator,2,A')
    const parsed = computed(() => {
      if (!csvText.value.trim()) return { ok: true as const, columns: [] as string[], rows: [] as Record<string, string>[] }
      try {
        const records = parseCsv(csvText.value)
        return { ok: true as const, columns: Object.keys(records[0] ?? {}), rows: records }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })
    const jsonOutput = computed(() => (parsed.value.ok ? JSON.stringify(parsed.value.rows, null, 2) : ''))
    const mdOutput = computed(() => {
      if (!parsed.value.ok || !parsed.value.rows.length) return ''
      try {
        return recordsToMarkdownTable(parsed.value.rows)
      } catch {
        return ''
      }
    })

    // —— Tab 2：编码转换（源 GBK 系 → UTF-8）—— //
    // ---- 编码转换：读文件 → 按源编码解码 → 转 UTF-8 ----
    const sourceEncoding = ref('gbk')
    const converted = ref('')
    const convertError = ref('')
    const convertFilename = ref('converted.csv')

    const handleConvertFile = (event: Event) => {
      const input = event.target as HTMLInputElement
      const file = input.files?.[0]
      if (!file) return
      convertFilename.value = file.name.replace(/\.[^.]*$/, '') + '-utf8.csv'
      convertError.value = ''
      file.arrayBuffer().then(
        (buffer) => {
          try {
            converted.value = new TextDecoder(sourceEncoding.value).decode(buffer)
          } catch (e) {
            convertError.value = t('tools.ui.csvUnsupportedEncoding', { message: (e as Error).message })
          }
        },
        () => (convertError.value = t('tools.ui.csvReadFailed'))
      )
      input.value = ''
    }

    // —— Tab 3：按行分割 —— //
    const chunkSize = ref(100)
    const chunks = computed<string[]>(() => {
      if (!csvText.value.trim()) return []
      const lines = csvText.value.split(/\r?\n/)
      const out: string[] = []
      for (let i = 0; i < lines.length; i += chunkSize.value) {
        out.push(lines.slice(i, i + chunkSize.value).join('\n'))
      }
      return out
    })

    return () => {
      // 渲染函数体内提取常量：ref.value 跨嵌套闭包（map 回调）不保持判别收窄，const 引用可收窄
      const result = parsed.value
      return (
      <ToolPageShell title={t('tools.item.csv-tools.title')} description={t('tools.item.csv-tools.desc')}>
        <Tabs v-model:activeKey={activeTab.value}>
          <TabPane key="preview" tab={t('tools.ui.csvPreview')}>
            <div class="tool-plain__panel">
              <span class="tool-plain__label">{t('tools.ui.csvCsvText')}</span>
              <Input type="textarea"
                value={csvText.value}
                autoSize={{ minRows: 5, maxRows: 12 }}
                onChange={(e: { target: { value: string } }) => (csvText.value = e.target.value)}
              />
              <div class="tool-plain__divider" />
              {!result.ok ? (
                <div class="transform-pane__error" role="alert">{result.message}</div>
              ) : result.rows.length ? (
                <>
                  <span class="tool-plain__label">{t('tools.ui.csvPreviewRows', { count: result.rows.length })}</span>
                  <div class="csv-pane__table-wrap">
                    <table class="csv-pane__table">
                      <thead>
                        <tr>
                          {result.columns.map((col) => (
                            <th key={col}>{col}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.rows.slice(0, 50).map((row, i) => (
                          <tr key={i}>
                            {result.columns.map((col) => (
                              <td key={col}>{row[col]}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div class="tool-plain__divider" />
                  <div class="tool-plain__controls">
                    <Button
                      type="primary"
                      onClick={() => copyText(jsonOutput.value, t('tools.ui.copiedJson'))}
                    >
                      {t('tools.ui.csvCopyJson')}
                    </Button>
                    <Button
                      disabled={!mdOutput.value}
                      onClick={() => copyText(mdOutput.value, t('tools.ui.copiedMarkdown'))}
                    >
                      {t('tools.ui.csvCopyMarkdown')}
                    </Button>
                  </div>
                </>
              ) : null}
            </div>
          </TabPane>

          <TabPane key="encoding" tab={t('tools.ui.csvEncoding')}>
            <div class="tool-plain__panel">
              <p class="tool-plain__label">
                {t('tools.ui.csvEncodingNote')}
              </p>
              <div class="tool-plain__controls">
                <div class="tool-plain__field">
                  <span class="tool-plain__label">{t('tools.ui.csvFileEncoding')}</span>
                  <Select
                    value={sourceEncoding.value}
                    options={ENCODINGS}
                    class="unit-pane__select"
                    onChange={(v: string) => (sourceEncoding.value = v)}
                  />
                </div>
                <input type="file" class="csv-pane__file" accept=".csv,.txt" onChange={handleConvertFile} />
              </div>
              {convertError.value ? (
                <>
                  <div class="tool-plain__divider" />
                  <div class="transform-pane__error" role="alert">{convertError.value}</div>
                </>
              ) : converted.value ? (
                <>
                  <div class="tool-plain__divider" />
                  <span class="tool-plain__label">{t('tools.ui.csvConvertResult')}</span>
                  <Input type="textarea" value={converted.value} readonly autoSize={{ minRows: 5, maxRows: 12 }} />
                  <div class="tool-plain__divider" />
                  <Button type="primary" onClick={() => downloadText(converted.value, convertFilename.value)}>
                    {t('tools.ui.csvDownloadUtf8')}
                  </Button>
                </>
              ) : null}
            </div>
          </TabPane>

          <TabPane key="split" tab={t('tools.ui.csvSplit')}>
            <div class="tool-plain__panel">
              <div class="tool-plain__controls">
                <div class="tool-plain__field">
                  <span class="tool-plain__label">{t('tools.ui.csvChunkLines')}</span>
                  <Input
                    value={String(chunkSize.value)}
                    onChange={(e: { target: { value: string } }) => {
                      const n = Math.floor(Number(e.target.value))
                      chunkSize.value = Number.isFinite(n) && n > 0 ? n : 1
                    }}
                  />
                </div>
              </div>
              <div class="tool-plain__divider" />
              {chunks.value.length ? (
                <>
                  <span class="tool-plain__label">{t('tools.ui.csvChunkSummary', { count: chunks.value.length })}</span>
                  <div class="csv-pane__chunks">
                    {chunks.value.map((chunk, i) => (
                      <div key={i} class="csv-pane__chunk">
                        <span class="csv-pane__chunk-label">{t('tools.ui.csvChunkLabel', { i: i + 1, lines: chunk.split('\n').length })}</span>
                        <div class="tool-plain__actions">
                          <Button size="small" onClick={() => copyText(chunk, t('tools.ui.copiedChunk', { i: i + 1 }))}>
                            {t('tools.ui.copyShort')}
                          </Button>
                          <Button size="small" onClick={() => downloadText(chunk, `chunk-${i + 1}.csv`)}>
                            {t('tools.ui.csvDownload')}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p class="tool-plain__label">{t('tools.ui.csvHint')}</p>
              )}
            </div>
          </TabPane>
        </Tabs>
      </ToolPageShell>
      )
    }
  }
})
