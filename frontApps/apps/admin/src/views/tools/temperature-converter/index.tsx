import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { TEMPERATURE_SCALES, convertTemperature } from '../utils/unitConvert'

export const routeMeta: RouteMeta = {
  title: '温度转换器',
  description: '摄氏、华氏、开尔文、兰金、德利尔、牛顿、列氏 7 种温标并列实时互转。',
  keywords: ['温度转换', '摄氏度', '华氏度', '开尔文', '温标'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 温度转换器（W2）：7 温标并列输入联动（参考站同款交互）。
 * 焦点温标持有真值，其余温标全部由它派生；换算内核见 utils/unitConvert.ts。
 */
export default defineComponent({
  name: 'ToolsTemperatureConverter',
  setup() {
    const { t } = useI18n()
    const focusKey = ref('c')
    const focusText = ref('25')

    const focusValue = computed(() => Number(focusText.value))
    const isValid = computed(() => focusText.value.trim() !== '' && Number.isFinite(focusValue.value))

    /** 非焦点温标的派生显示值 */
    const displayOf = (key: string): string => {
      if (key === focusKey.value) return focusText.value
      if (!isValid.value) return ''
      const v = convertTemperature(focusValue.value, focusKey.value, key)
      return String(Number(v.toFixed(4)))
    }

    return () => (
      <ToolPageShell title={t('tools.item.temperature-converter.title')} description={t('tools.item.temperature-converter.desc')}>
        <div class="tool-plain__panel">
          <div class="temp-pane__grid">
            {TEMPERATURE_SCALES.map((scale) => (
              <div key={scale.key} class="temp-pane__field">
                <span class="temp-pane__label">{t(scale.nameKey)}</span>
                <Input
                  value={displayOf(scale.key)}
                  placeholder={isValid.value ? '' : t('tools.ui.valuePlaceholder')}
                  onChange={(e: { target: { value: string } }) => {
                    focusKey.value = scale.key
                    focusText.value = e.target.value
                  }}
                />
              </div>
            ))}
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
