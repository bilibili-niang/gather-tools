import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { InputNumber } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { calculateEta } from '../utils/financeCalc'

export const routeMeta: RouteMeta = {
  title: '预计到达时间计算器',
  description: '按「已用时间完成的任务数」估算全部任务总耗时与完成时刻。',
  keywords: ['eta', '耗时估算', '进度', '预计完成'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** ETA 计算器（W2），内核见 utils/financeCalc.ts */
export default defineComponent({
  name: 'ToolsEtaCalculator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：已完成数/已用小时/总数 ----
    const doneCount = ref(3)
    const spentHours = ref(1.5)
    const totalCount = ref(10)

    // ---- 派生计算：ETA 结果 + 明细行 ----
    const result = computed(() => {
      try {
        return {
          ok: true as const,
          data: calculateEta({ doneCount: doneCount.value, spentMinutes: spentHours.value * 60, totalCount: totalCount.value })
        }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const rows = computed(() => {
      if (!result.value.ok) return []
      const d = result.value.data
      return [
        { label: t('tools.ui.etaPerTask'), value: t('tools.ui.etaMinutes', { minutes: d.perTaskMinutes }) },
        { label: t('tools.ui.etaTotal'), value: t('tools.ui.etaMinutes', { minutes: d.totalMinutes }) },
        { label: t('tools.ui.etaRemain'), value: d.remainHuman },
        { label: t('tools.ui.etaFinish'), value: d.etaTime }
      ]
    })

    return () => (
      <ToolPageShell title={t('tools.item.eta-calculator.title')} description={t('tools.item.eta-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.etaDoneCount')}</span>
              <InputNumber
                value={doneCount.value}
                min={1}
                precision={0}
                onChange={(v: number | string | null) => (doneCount.value = Math.max(1, Math.floor(Number(v) || 1)))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.etaSpentHours')}</span>
              <InputNumber
                value={spentHours.value}
                min={0}
                step={0.5}
                onChange={(v: number | string | null) => (spentHours.value = Math.max(0, Number(v) || 0))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.etaTotalCount')}</span>
              <InputNumber
                value={totalCount.value}
                min={1}
                precision={0}
                onChange={(v: number | string | null) => (totalCount.value = Math.max(1, Math.floor(Number(v) || 1)))}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {!result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <div key={row.label} class="unit-pane__row-static">
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
