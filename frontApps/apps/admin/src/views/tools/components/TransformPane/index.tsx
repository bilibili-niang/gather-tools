import { defineComponent, computed, ref, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Empty } from '@pkg/ui'
import { copyText } from '@pkg/utils'

/**
 * 文本转换双栏面板（W2 json/yaml/xml 系工具共用，2+ 工具消费）：
 * 左输入右输出、输入即算、错误内联展示（FR-D7）、一键复制。
 */
export default defineComponent({
  name: 'ToolsTransformPane',
  props: {
    /** 输入占位文案（不传则走 tools.ui.inputPlaceholder，随语言切换） */
    placeholder: { type: String, default: '' },
    /** 纯转换函数；抛错则输出区显示错误（FR-D7） */
    transform: {
      type: Function as PropType<(input: string) => string>,
      required: true
    },
    /** 结果为空时输出区占位（不传则走 tools.ui.emptyHint，随语言切换） */
    emptyHint: { type: String, default: '' }
  },
  setup(props) {
    const { t } = useI18n()
    const input = ref('')
    const placeholderText = computed(() => props.placeholder || t('tools.ui.inputPlaceholder'))
    const emptyHintText = computed(() => props.emptyHint || t('tools.ui.emptyHint'))

    const output = computed(() => {
      const raw = input.value
      if (!raw.trim()) return { ok: true as const, text: '' }
      try {
        return { ok: true as const, text: props.transform(raw) }
      } catch (e) {
        return { ok: false as const, text: (e as Error)?.message || String(e) }
      }
    })

    return () => (
      <div class="tool-plain__panel">
        <div class="transform-pane">
          <div class="transform-pane__col">
            <span class="tool-plain__label">{t('tools.ui.inputLabel')}</span>
            <Input type="textarea"
              value={input.value}
              placeholder={placeholderText.value}
              autoSize={{ minRows: 10, maxRows: 22 }}
              onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
            />
          </div>
          <div class="transform-pane__col">
            <span class="tool-plain__label">{t('tools.ui.outputLabel')}</span>
            {output.value.ok ? (
              output.value.text ? (
                <Input type="textarea" value={output.value.text} readonly autoSize={{ minRows: 10, maxRows: 22 }} />
              ) : (
                <div class="transform-pane__placeholder">
                  <Empty description={emptyHintText.value} />
                </div>
              )
            ) : (
              <div class="transform-pane__error" role="alert">
                {t('tools.ui.parseFailed', { message: output.value.text })}
              </div>
            )}
          </div>
        </div>
        <div class="transform-pane__actions">
          <Button
            type="primary"
            disabled={!output.value.ok || !output.value.text}
            onClick={() => copyText(output.value.ok ? output.value.text : '', t('tools.ui.copiedResult'))}
          >
            {t('tools.ui.copyResult')}
          </Button>
        </div>
      </div>
    )
  }
})
