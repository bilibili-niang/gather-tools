import { defineComponent, computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import dayjs, { Dayjs } from 'dayjs'
import { useRoute, useRouter } from 'vue-router'
import { DatePicker, Radio, Tag, Empty } from '@pkg/ui'
import { computeDiff, formatDateTime, type WorkdayMode } from '../../utils/timeMath'
import { HOLIDAY_YEARS } from '@/constants/holidays'

const FMT = 'YYYY-MM-DD HH:mm:ss'

const pad = (n: number) => String(n).padStart(2, '0')

/** now ± N 天的本地格式化串（默认值用，秒级） */
const defaultStamp = (offsetDays: number) => {
  const d = new Date(Date.now() + offsetDays * 86400_000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

/** query 里的日期串校验（合法才收） */
const normalizeQueryDate = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  return dayjs(v).isValid() ? dayjs(v).format(FMT) : null
}

const toDayjs = (v: string) => dayjs(v)

/**
 * Tab 一「两个时间之差」（FR-B1~B9）：输入即算；
 * 倒置区间自动交换 + 提示条；工作日支持调休/纯星期双口径；节假日逐日清单。
 */
export default defineComponent({
  name: 'ToolsDiffTab',
  setup() {
    // ---- 状态：起止时间 / 工作日口径（初值来自 URL query） ----
    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()

    const startStr = ref(normalizeQueryDate(route.query.start) ?? defaultStamp(-7))
    const endStr = ref(normalizeQueryDate(route.query.end) ?? defaultStamp(0))
    const mode = ref<WorkdayMode>(route.query.mode === 'weekday' ? 'weekday' : 'tiaoxiu')

    // ---- URL 双向同步：状态进 URL（刷新/分享不丢）+ 外部导航回填 ----
    // FR-A7：状态进 URL，刷新/分享不丢
    watch([startStr, endStr, mode], () => {
      router
        .replace({
          query: { ...route.query, tab: 'diff', start: startStr.value, end: endStr.value, mode: mode.value }
        })
        .catch(() => {})
    })

    // 外部导航（分享链接）同步入参；值相同不会成环
    watch(
      () => route.query,
      (q) => {
        const s = normalizeQueryDate(q.start)
        if (s && s !== startStr.value) startStr.value = s
        const e = normalizeQueryDate(q.end)
        if (e && e !== endStr.value) endStr.value = e
        if ((q.mode === 'weekday' || q.mode === 'tiaoxiu') && q.mode !== mode.value) mode.value = q.mode
      }
    )

    // ---- 派生：时间差结果 + 节假日提示 ----
    const start = computed(() => toDayjs(startStr.value))
    const end = computed(() => toDayjs(endStr.value))
    const inputValid = computed(() => start.value.isValid() && end.value.isValid())
    const result = computed(() =>
      inputValid.value ? computeDiff(start.value, end.value, mode.value) : null
    )

    const holidayNote = computed(() =>
      HOLIDAY_YEARS.length
        ? t('tools.ui.timeHolidayNoteAdjusted', { years: HOLIDAY_YEARS.join('、') })
        : t('tools.ui.timeHolidayNoteDefault')
    )

    // ---- 渲染：输入区 + 结果 / 工作日明细 / 节假日清单 ----
    return () => {
      const r = result.value
      return (
        <div class="time-calc__panel">
          <div class="time-calc__inputs">
            <label class="time-calc__field">
              <span class="time-calc__field-label">{t('tools.ui.timeStart')}</span>
              <DatePicker
                value={startStr.value}
                format={FMT}
                valueFormat={FMT}
                showTime
                placeholder={t('tools.ui.timePickStart')}
                onChange={(v: string) => (startStr.value = v ?? '')}
              />
            </label>
            <label class="time-calc__field">
              <span class="time-calc__field-label">{t('tools.ui.timeEnd')}</span>
              <DatePicker
                value={endStr.value}
                format={FMT}
                valueFormat={FMT}
                showTime
                placeholder={t('tools.ui.timePickEnd')}
                onChange={(v: string) => (endStr.value = v ?? '')}
              />
            </label>
          </div>

          {!r ? (
            <Empty description={t('tools.ui.timeEmpty')} />
          ) : (
            <>
              {r.swapped ? (
                <div class="time-calc__notice" role="status">
                  {t('tools.ui.timeSwapped', {
                    start: formatDateTime(end.value),
                    end: formatDateTime(start.value),
                  })}
                </div>
              ) : null}

              <div class="time-calc__divider" />

              <section class="time-calc__section">
                <h3 class="time-calc__section-title">{t('tools.ui.timeInterval')}</h3>
                <p class="time-calc__result-main">
                  {t('tools.ui.timeBreakdown', {
                    d: r.breakdown.days,
                    h: r.breakdown.hours,
                    m: r.breakdown.minutes,
                    s: r.breakdown.seconds,
                  })}
                </p>
                <p class="time-calc__result-sub">
                  {t('tools.ui.timeTotalHours', {
                    hours: r.totalHours,
                    minutes: r.totalMinutes,
                    seconds: r.totalSeconds,
                  })}
                </p>
              </section>

              <section class="time-calc__section">
                <div class="time-calc__section-head">
                  <h3 class="time-calc__section-title">{t('tools.ui.timeRangeStats')}</h3>
                  <Radio.Group
                    value={mode.value}
                    onChange={(e: { target: { value: WorkdayMode } }) => (mode.value = e.target.value)}
                  >
                    <Radio.Button value="tiaoxiu">{t('tools.ui.timeModeTiaoxiu')}</Radio.Button>
                    <Radio.Button value="weekday">{t('tools.ui.timeModeWeekday')}</Radio.Button>
                  </Radio.Group>
                </div>
                <div class="time-calc__stats">
                  <div class="time-calc__stat">
                    <span class="time-calc__stat-num">{r.stats.totalDays}</span>
                    <span class="time-calc__stat-label">{t('tools.ui.timeTotalDays')}</span>
                  </div>
                  <div class="time-calc__stat">
                    <span class="time-calc__stat-num">{r.stats.workdays}</span>
                    <span class="time-calc__stat-label">
                      {t('tools.ui.timeWorkdays', {
                        mode: mode.value === 'tiaoxiu' ? t('tools.ui.timeModeTiaoxiuShort') : t('tools.ui.timeModeWeekdayShort'),
                      })}
                    </span>
                  </div>
                  <div class="time-calc__stat">
                    <span class="time-calc__stat-num">{r.stats.weekendDays}</span>
                    <span class="time-calc__stat-label">{t('tools.ui.timeWeekend')}</span>
                  </div>
                  <div class="time-calc__stat">
                    <span class="time-calc__stat-num">{r.stats.weeks}</span>
                    <span class="time-calc__stat-label">{t('tools.ui.timeWeeks')}</span>
                  </div>
                </div>
              </section>

              <section class="time-calc__section">
                <h3 class="time-calc__section-title">{t('tools.ui.timeHolidays')}</h3>
                {r.tooLarge ? (
                  <p class="time-calc__muted">{t('tools.ui.timeSpanTooLong')}</p>
                ) : r.holidays.length ? (
                  <div class="time-calc__holidays">
                    {r.holidays.map((h) => (
                      <span key={h.date} class="time-calc__holiday-item">
                        <Tag class="time-calc__holiday-tag">{h.name}</Tag>
                        {h.date}（{h.weekday}）
                      </span>
                    ))}
                  </div>
                ) : (
                  <p class="time-calc__muted">{t('tools.ui.timeNoHolidays')}</p>
                )}
                {r.missingYears.length ? (
                  <p class="time-calc__warning">
                    {t('tools.ui.timeMissingYears', { years: r.missingYears.join('、') })}
                  </p>
                ) : null}
                <p class="time-calc__footnote">{holidayNote.value}</p>
              </section>
            </>
          )}
        </div>
      )
    }
  }
})
