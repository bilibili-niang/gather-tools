import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Input, Select } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { DEFAULT_LIST_OPTIONS, transformList, type ListTransformOptions } from '../utils/textTransform'

export const routeMeta: RouteMeta = {
  title: '列表格式转换',
  description: '批量处理文本行：去空白、去重、排序、大小写、前后缀包裹与分隔符替换。',
  keywords: ['列表', '去重', '排序', '文本行', '批量处理'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const SORT_OPTIONS = [
  { key: 'tools.ui.listSortNone', value: 'none' },
  { key: 'tools.ui.listSortAsc', value: 'asc' },
  { key: 'tools.ui.listSortDesc', value: 'desc' },
  { key: 'tools.ui.listSortLengthAsc', value: 'length-asc' },
  { key: 'tools.ui.listSortLengthDesc', value: 'length-desc' }
]

const CASE_OPTIONS = [
  { key: 'tools.ui.listCaseNone', value: 'none' },
  { key: 'tools.ui.listCaseLower', value: 'lower' },
  { key: 'tools.ui.listCaseUpper', value: 'upper' }
]

const SEPARATOR_OPTIONS = [
  { key: 'tools.ui.listSepNewline', value: '\n' },
  { key: 'tools.ui.listSepComma', value: ',' },
  { key: 'tools.ui.listSepSpace', value: ' ' },
  { key: 'tools.ui.listSepPipe', value: '|' }
]

/** 列表格式转换（W2），内核见 utils/textTransform.ts */
export default defineComponent({
  name: 'ToolsListConverter',
  setup() {
    // ---- 状态：原始列表 / 转换选项 ----
    const { t } = useI18n()
    const input = ref('banana\napple\n cherry\napple\n')
    const options = ref<ListTransformOptions>({ ...DEFAULT_LIST_OPTIONS })
    const withLabels = (opts: Array<{ key: string; value: string }>) => opts.map((o) => ({ label: t(o.key), value: o.value }))

    // ---- 派生：按选项转换后的输出 ----
    const output = computed(() => {
      if (!input.value.trim()) return ''
      return transformList(input.value, options.value)
    })

    return () => (
      <ToolPageShell title={t('tools.item.list-converter.title')} description={t('tools.item.list-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Checkbox
              checked={options.value.trim}
              onChange={(e: { target: { checked: boolean } }) => (options.value = { ...options.value, trim: e.target.checked })}
            >
              {t('tools.ui.listTrim')}
            </Checkbox>
            <Checkbox
              checked={options.value.removeEmpty}
              onChange={(e: { target: { checked: boolean } }) => (options.value = { ...options.value, removeEmpty: e.target.checked })}
            >
              {t('tools.ui.listRemoveEmpty')}
            </Checkbox>
            <Checkbox
              checked={options.value.dedupe}
              onChange={(e: { target: { checked: boolean } }) => (options.value = { ...options.value, dedupe: e.target.checked })}
            >
              {t('tools.ui.listDedupe')}
            </Checkbox>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.listSort')}</span>
              <Select
                value={options.value.sort}
                options={withLabels(SORT_OPTIONS)}
                class="unit-pane__select"
                onChange={(v: ListTransformOptions['sort']) => (options.value = { ...options.value, sort: v })}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.listCase')}</span>
              <Select
                value={options.value.caseTransform}
                options={withLabels(CASE_OPTIONS)}
                class="unit-pane__select"
                onChange={(v: ListTransformOptions['caseTransform']) => (options.value = { ...options.value, caseTransform: v })}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.listSeparator')}</span>
              <Select
                value={options.value.separator}
                options={withLabels(SEPARATOR_OPTIONS)}
                class="unit-pane__select"
                onChange={(v: string) => (options.value = { ...options.value, separator: v })}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.listPrefix')}</span>
              <Input
                value={options.value.prefix}
                placeholder={t('tools.ui.listPrefixPlaceholder')}
                onChange={(e: { target: { value: string } }) => (options.value = { ...options.value, prefix: e.target.value })}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.listSuffix')}</span>
              <Input
                value={options.value.suffix}
                placeholder={t('tools.ui.listSuffixPlaceholder')}
                onChange={(e: { target: { value: string } }) => (options.value = { ...options.value, suffix: e.target.value })}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.listInputLabel')}</span>
              <Input type="textarea"
                value={input.value}
                autoSize={{ minRows: 8, maxRows: 18 }}
                onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.outputLabel')}</span>
              <Input type="textarea" value={output.value} readonly autoSize={{ minRows: 8, maxRows: 18 }} />
            </div>
          </div>
          <div class="transform-pane__actions">
            <Button type="primary" disabled={!output.value} onClick={() => copyText(output.value, t('tools.ui.copiedResult'))}>
              {t('tools.ui.copyResult')}
            </Button>
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
