import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { InputNumber, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { changePercent, percentageOf, whatPercent } from '../utils/financeCalc'

export const routeMeta: RouteMeta = {
  title: '百分比计算器',
  description: '求数值的百分比、占比与增降幅，三种模式双向换算。',
  keywords: ['百分比', '占比', '增幅', '降幅', '换算'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

type Mode = 'of' | 'what' | 'change'

const MODE_HINT_KEY: Record<Mode, string> = {
  of: 'tools.ui.pctHintOf',
  what: 'tools.ui.pctHintWhat',
  change: 'tools.ui.pctHintChange'
}

/** 百分比计算器（W2）：三模式输入即算，内核见 utils/financeCalc.ts */
export default defineComponent({
  name: 'ToolsPercentageCalculator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：计算模式 + 两个操作数 ----
    const mode = ref<Mode>('of')
    const a = ref<number>(200)
    const b = ref<number>(15)

    const firstLabel = computed(() => (mode.value === 'change' ? t('tools.ui.pctFirstOriginal') : t('tools.ui.pctFirstValue')))
    const secondLabel = computed(() => (
      mode.value === 'of' ? t('tools.ui.pctSecondValue') : mode.value === 'what' ? t('tools.ui.pctSecondTotal') : t('tools.ui.pctSecondNew')
    ))

    // ---- 派生计算：按模式计算百分比结果 + 动态标签 ----
    const result = computed<string>(() => {
      if (!Number.isFinite(a.value) || !Number.isFinite(b.value)) return '—'
      if (mode.value === 'of') return `${percentageOf(a.value, b.value)}`
      if (mode.value === 'what') {
        const pct = whatPercent(a.value, b.value)
        return Number.isNaN(pct) ? t('tools.ui.pctZeroTotal') : `${pct}%`
      }
      const pct = changePercent(a.value, b.value)
      if (Number.isNaN(pct)) return t('tools.ui.pctZeroOriginal')
      const trend = pct > 0 ? t('tools.ui.pctIncrease') : pct < 0 ? t('tools.ui.pctDecrease') : t('tools.ui.pctFlat')
      return t('tools.ui.pctTrend', { pct: `${pct > 0 ? '+' : ''}${pct}`, trend })
    })

    return () => (
      <ToolPageShell title={t('tools.item.percentage-calculator.title')} description={t('tools.item.percentage-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={mode.value}
              onChange={(e: { target: { value: Mode } }) => (mode.value = e.target.value)}
            >
              <Radio.Button value="of">{t('tools.ui.pctModeOf')}</Radio.Button>
              <Radio.Button value="what">{t('tools.ui.pctModeWhat')}</Radio.Button>
              <Radio.Button value="change">{t('tools.ui.pctModeChange')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <p class="tool-plain__label">{t(MODE_HINT_KEY[mode.value])}</p>
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{firstLabel.value}</span>
              <InputNumber
                value={a.value}
                onChange={(v: number | string | null) => (a.value = Number(v) || 0)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{secondLabel.value}</span>
              <InputNumber
                value={b.value}
                onChange={(v: number | string | null) => (b.value = Number(v) || 0)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.result')}</span>
          <span class="tool-plain__big-number">{result.value}</span>
        </div>
      </ToolPageShell>
    )
  }
})
