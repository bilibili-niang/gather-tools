import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, InputNumber, Radio } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { calculateLife } from '../utils/financeCalc'

export const routeMeta: RouteMeta = {
  title: '人生计算器',
  description: '出生日期计算已活天数、人生进度条、下一个整千天、退休与生日倒计时。',
  keywords: ['人生', '进度', '已活天数', '退休', '倒计时'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 人生计算器（W2），内核见 utils/financeCalc.ts */
export default defineComponent({
  name: 'ToolsLifeCalculator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：出生日期/预期寿命/性别 ----
    const birth = ref('1998-06-15')
    const expectancy = ref(78)
    const gender = ref<'male' | 'female'>('male')

    // ---- 派生计算：人生进度结果 + 明细行 ----
    const result = computed(() => {
      try {
        return { ok: true as const, data: calculateLife(birth.value, expectancy.value, gender.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const rows = computed(() => {
      if (!result.value.ok) return []
      const d = result.value.data
      return [
        { label: t('tools.ui.lifeLivedDays'), value: t('tools.ui.lifeDaysWeeks', { days: d.livedDays.toLocaleString('zh-CN'), weeks: d.livedWeeks.toLocaleString('zh-CN') }) },
        { label: t('tools.ui.lifeProgress'), value: t('tools.ui.lifeProgressValue', { percent: d.progressPercent, remain: d.remainDays.toLocaleString('zh-CN') }) },
        { label: t('tools.ui.lifeNextThousand'), value: d.nextRoundDay ? t('tools.ui.lifeThousandValue', { days: d.nextRoundDay.days.toLocaleString('zh-CN'), date: d.nextRoundDay.date, inDays: d.nextRoundDay.inDays }) : '—' },
        { label: t('tools.ui.lifeNextBirthday'), value: t('tools.ui.lifeBirthdayValue', { date: d.nextBirthday.date, inDays: d.nextBirthday.inDays, age: d.nextBirthday.turningAge }) },
        { label: t('tools.ui.lifeRetire'), value: d.retireInDays > 0 ? t('tools.ui.lifeRetireIn', { date: d.retireDate, days: d.retireInDays.toLocaleString('zh-CN') }) : `${d.retireDate}（${t('tools.ui.lifeRetired')}）` }
      ]
    })

    return () => (
      <ToolPageShell title={t('tools.item.life-calculator.title')} description={t('tools.item.life-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.lifeBirthDate')}</span>
              <Input
                type="date"
                value={birth.value}
                onChange={(e: { target: { value: string } }) => (birth.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.lifeExpectancy')}</span>
              <InputNumber
                value={expectancy.value}
                min={1}
                max={150}
                precision={0}
                onChange={(v: number | string | null) => (expectancy.value = Math.min(150, Math.max(1, Math.floor(Number(v) || 78))))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.lifeGender')}</span>
              <Radio.Group
                value={gender.value}
                onChange={(e: { target: { value: 'male' | 'female' } }) => (gender.value = e.target.value)}
              >
                <Radio.Button value="male">{t('tools.ui.lifeMale')}</Radio.Button>
                <Radio.Button value="female">{t('tools.ui.lifeFemale')}</Radio.Button>
              </Radio.Group>
            </div>
          </div>
          <div class="tool-plain__divider" />
          {!result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <div key={row.label} class="unit-pane__row-static unit-pane__row--wide">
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
