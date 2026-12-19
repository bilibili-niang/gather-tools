import { defineComponent, computed, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { ColorPicker, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { hexToRgb, parseColorToAll, rgbToHex } from '../utils/colorConvert'

export const routeMeta: RouteMeta = {
  title: '颜色转换器',
  description: 'HEX / RGB / HSL 颜色格式互转，支持取色器与文本输入。',
  keywords: ['颜色转换', 'hex', 'rgb', 'hsl', '取色器'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 颜色转换器（W2）：取色器或任意格式文本输入 → HEX/RGB/HSL 并列展示逐行复制。
 * 内核见 utils/colorConvert.ts。
 */
export default defineComponent({
  name: 'ToolsColorConverter',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：色值文本 + 解析错误态 ----
    const text = ref('#4f6ef7')
    const error = ref('')

    // 解析副作用（写 error）放 watchEffect：computed 内写 ref 属规则禁止的反模式
    const parsed = ref<ReturnType<typeof parseColorToAll> | null>(null)
    watchEffect(() => {
      if (!text.value.trim()) {
        parsed.value = null
        error.value = ''
        return
      }
      try {
        parsed.value = parseColorToAll(text.value)
        error.value = ''
      } catch (e) {
        parsed.value = null
        error.value = (e as Error).message
      }
    })

    // ---- 派生计算：色值解析（响应式）+ 各格式结果行 + 取色器绑定值 ----
    const rows = computed(() => {
      if (!parsed.value) return []
      return [
        { label: 'HEX', value: parsed.value.hex },
        { label: 'RGB', value: parsed.value.rgb },
        { label: 'HSL', value: parsed.value.hsl }
      ]
    })

    const pickerValue = computed(() => {
      try {
        return rgbToHex(hexToRgb(parsed.value?.hex ?? '#4f6ef7'))
      } catch {
        return '#4f6ef7'
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.color-converter.title')} description={t('tools.item.color-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <ColorPicker
              value={pickerValue.value}
              onChange={(hex: string) => {
                text.value = hex
              }}
            />
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.colorTextLabel')}</span>
              <Input
                value={text.value}
                placeholder={t('tools.ui.colorPlaceholder')}
                onChange={(e: { target: { value: string } }) => (text.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : (
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <button
                  key={row.label}
                  class="unit-pane__row"
                  onClick={() => copyText(row.value, t('tools.ui.copiedUnit', { name: row.label }))}
                >
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
