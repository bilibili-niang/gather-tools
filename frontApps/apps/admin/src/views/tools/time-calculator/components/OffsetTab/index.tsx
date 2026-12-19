import { defineComponent, computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs from 'dayjs'
import { useRoute, useRouter } from 'vue-router'
import { DatePicker, InputNumber, Radio, Select, Button } from '@pkg/ui'
import { copyText } from '@pkg/utils'
import {
  computeOffset,
  formatDateTime,
  OFFSET_LIMITS,
  type OffsetUnit
} from '../../utils/timeMath'

const FMT = 'YYYY-MM-DD HH:mm:ss'

const UNIT_KEYS: { i18nKey: string; value: OffsetUnit }[] = [
  { i18nKey: 'tools.ui.timeUnitSecond', value: 'second' },
  { i18nKey: 'tools.ui.timeUnitMinute', value: 'minute' },
  { i18nKey: 'tools.ui.timeUnitHour', value: 'hour' },
  { i18nKey: 'tools.ui.timeUnitDay', value: 'day' },
  { i18nKey: 'tools.ui.timeUnitWeek', value: 'week' }
]

const isOffsetUnit = (v: unknown): v is OffsetUnit =>
  typeof v === 'string' && v in OFFSET_LIMITS

/**
 * Tab 二「时间加减」（FR-C1~C7）：起始时间 + 加/减 + 数量 + 单位 → 结果时间。
 * 单位表冻结五个（秒/分钟/小时/天/周）；数量按单位分档钳制；结果一键复制。
 */
export default defineComponent({
  name: 'ToolsOffsetTab',
  setup() {
    // ---- 状态：基准时间 / 加减方向 / 单位 / 数值（初值来自 URL query） ----
    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()

    const baseStr = ref(dayjs().format(FMT))
    const direction = ref<'add' | 'sub'>(
      route.query.dir === 'sub' ? 'sub' : 'add'
    )
    const unit = ref<OffsetUnit>(isOffsetUnit(route.query.unit) ? route.query.unit : 'hour')
    const amount = ref<number>(Number(route.query.amount) > 0 ? Math.floor(Number(route.query.amount)) : 1)

    const copying = ref(false)
    const unitOptions = computed(() => UNIT_KEYS.map((u) => ({ label: t(u.i18nKey), value: u.value })))

    // FR-A7：状态进 URL
    watch([direction, unit, amount], () => {
      router
        .replace({
          query: {
            ...route.query,
            tab: 'offset',
            dir: direction.value,
            unit: unit.value,
            amount: String(amount.value)
          }
        })
        .catch(() => {})
    })

    // ---- 派生：单位选项 / 偏移结果 / 结果文本 ----
    const base = computed(() => dayjs(baseStr.value))
    const inputValid = computed(() => base.value.isValid())
    const result = computed(() =>
      inputValid.value
        ? computeOffset(base.value, direction.value, amount.value, unit.value)
        : null
    )
    const resultText = computed(() =>
      result.value ? formatDateTime(result.value.result) : ''
    )

    const copyResult = async () => {
      if (!resultText.value || copying.value) return
      copying.value = true
      try {
        await copyText(resultText.value, t('tools.ui.timeCopiedOffset'))
      } finally {
        copying.value = false
      }
    }

    return () => {
      const r = result.value
      return (
        <div class="time-calc__panel">
          <div class="time-calc__inputs">
            <label class="time-calc__field">
              <span class="time-calc__field-label">{t('tools.ui.timeOffsetStart')}</span>
              <DatePicker
                value={baseStr.value}
                format={FMT}
                valueFormat={FMT}
                showTime
                placeholder={t('tools.ui.timePickOffsetStart')}
                onChange={(v: string) => (baseStr.value = v ?? dayjs().format(FMT))}
              />
            </label>
          </div>

          <div class="time-calc__offset-row">
            <Radio.Group
              value={direction.value}
              onChange={(e: { target: { value: 'add' | 'sub' } }) => (direction.value = e.target.value)}
            >
              <Radio.Button value="add">{t('tools.ui.timeAdd')}</Radio.Button>
              <Radio.Button value="sub">{t('tools.ui.timeSubtract')}</Radio.Button>
            </Radio.Group>
            <InputNumber
              class="time-calc__amount"
              value={amount.value}
              min={1}
              max={OFFSET_LIMITS[unit.value]}
              precision={0}
              onChange={(v: number | string | null) => (amount.value = Math.max(1, Math.floor(Number(v) || 1)))}
            />
            <Select
              class="time-calc__unit"
              value={unit.value}
              options={unitOptions.value}
              onChange={(v: OffsetUnit) => {
                if (isOffsetUnit(v)) {
                  unit.value = v
                  // 切换单位后数量按新上限再钳制一次
                  amount.value = Math.min(amount.value, OFFSET_LIMITS[v])
                }
              }}
            />
          </div>

          <div class="time-calc__divider" />

          <section class="time-calc__section">
            <h3 class="time-calc__section-title">{t('tools.ui.timeResultTime')}</h3>
            {!r ? (
              <p class="time-calc__muted">{t('tools.ui.timePickBaseHint')}</p>
            ) : (
              <>
                <div class="time-calc__offset-result">
                  <p class="time-calc__result-main">{resultText.value}</p>
                  <Button size="small" onClick={copyResult}>
                    {t('tools.ui.copyShort')}
                  </Button>
                </div>
                <p class="time-calc__result-sub">{r.relativeLabel}</p>
              </>
            )}
          </section>
        </div>
      )
    }
  }
})
