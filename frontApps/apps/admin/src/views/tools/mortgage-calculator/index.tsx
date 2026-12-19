import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { InputNumber, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { LATEST_LPR, calculateMortgage, type RepaymentMode } from '../utils/financeCalc'

export const routeMeta: RouteMeta = {
  title: '房贷计算器',
  description: '等额本息/等额本金月供与总利息计算，支持组合贷款，内置最新 LPR 默认利率。',
  keywords: ['房贷', '月供', '利息', 'lpr', '公积金', '等额本息', '等额本金'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const money = (v: number): string =>
  v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** 房贷计算器（W2），内核见 utils/financeCalc.ts；LPR 手动维护（公布后更新） */
export default defineComponent({
  name: 'ToolsMortgageCalculator',
  setup() {
    // ---- 状态：还款方式 / 商贷与公积金金额 / 年限 / 利率 ----
    const { t } = useI18n()
    const mode = ref<RepaymentMode>('equal-payment')
    const commercialAmount = ref(100)
    const fundAmount = ref(0)
    const years = ref(30)
    // LATEST_LPR 为 as const 字面量对象，ref 需显式放宽为 number（InputNumber onChange 回填任意数值）
    const commercialRate = ref<number>(LATEST_LPR.commercial)
    const fundRate = ref<number>(LATEST_LPR.fundFirst)

    // ---- 派生：还款汇总 + 逐月明细 ----
    const summary = computed(() => {
      if (commercialAmount.value + fundAmount.value <= 0) return null
      if (years.value <= 0) return null
      return calculateMortgage({
        commercialAmount: commercialAmount.value,
        fundAmount: fundAmount.value,
        years: years.value,
        commercialRate: commercialRate.value,
        fundRate: fundRate.value,
        mode: mode.value
      })
    })

    const rows = computed(() => {
      if (!summary.value) return []
      const s = summary.value
      const perMonth = s.firstMonthPayment === s.lastMonthPayment
        ? money(s.firstMonthPayment)
        : `${money(s.firstMonthPayment)} → ${t('tools.ui.mortgageLastMonth', { amount: money(s.lastMonthPayment) })}`
      const modeLabel = mode.value === 'equal-payment' ? t('tools.ui.mortgageModeEqual') : t('tools.ui.mortgageModePrincipalFirst')
      return [
        { label: t('tools.ui.mortgagePayment', { mode: modeLabel }), value: perMonth },
        { label: t('tools.ui.mortgageMonths'), value: t('tools.ui.mortgagePeriods', { months: s.months, years: years.value }) },
        { label: t('tools.ui.mortgageTotalInterest'), value: t('tools.ui.mortgageCurrency', { yuan: money(s.totalInterest) }) },
        { label: t('tools.ui.mortgageTotalPayment'), value: t('tools.ui.mortgageCurrency', { yuan: money(s.totalPayment) }) }
      ]
    })

    return () => (
      <ToolPageShell title={t('tools.item.mortgage-calculator.title')} description={t('tools.item.mortgage-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <Radio.Group
              value={mode.value}
              onChange={(e: { target: { value: RepaymentMode } }) => (mode.value = e.target.value)}
            >
              <Radio.Button value="equal-payment">{t('tools.ui.mortgageModeEqual')}</Radio.Button>
              <Radio.Button value="equal-principal">{t('tools.ui.mortgageModePrincipal')}</Radio.Button>
            </Radio.Group>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.mortgageCommercialAmount')}</span>
              <InputNumber
                value={commercialAmount.value}
                min={0}
                onChange={(v: number | string | null) => (commercialAmount.value = Math.max(0, Number(v) || 0))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.mortgageFundAmount')}</span>
              <InputNumber
                value={fundAmount.value}
                min={0}
                onChange={(v: number | string | null) => (fundAmount.value = Math.max(0, Number(v) || 0))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.mortgageYears')}</span>
              <InputNumber
                value={years.value}
                min={1}
                max={50}
                precision={0}
                onChange={(v: number | string | null) => (years.value = Math.min(50, Math.max(1, Math.floor(Number(v) || 30))))}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.mortgageCommercialRate', { rate: LATEST_LPR.commercial })}</span>
              <InputNumber
                value={commercialRate.value}
                min={0}
                max={24}
                step={0.05}
                onChange={(v: number | string | null) => (commercialRate.value = Number(v) || 0)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.mortgageFundRate', { rate: LATEST_LPR.fundFirst })}</span>
              <InputNumber
                value={fundRate.value}
                min={0}
                max={24}
                step={0.05}
                onChange={(v: number | string | null) => (fundRate.value = Number(v) || 0)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {rows.value.length ? (
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <div key={row.label} class="unit-pane__row-static">
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value}</span>
                </div>
              ))}
            </div>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.mortgageEnterAmount')}</p>
          )}
          <p class="tool-plain__label">
            {t('tools.ui.mortgageNote', {
              date: LATEST_LPR.publishedAt,
              commercial: LATEST_LPR.commercial,
              fund: LATEST_LPR.fundFirst,
            })}
          </p>
        </div>
      </ToolPageShell>
    )
  }
})
