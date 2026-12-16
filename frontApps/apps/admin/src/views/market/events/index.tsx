/**
 * 事件影响时间轴页（/market/events，2026-11-10 多粒度需求）
 * 五级粒度切换（需求 .docs/11-10/事件影响时间轴多粒度切换需求.md）：
 * - 日：单日明细时间轴 + 上一日/下一日导航
 * - 周/月/季/年：周期聚合桶（判定组数/级别分布/方向占比），桶内「查看明细」下钻该周期明细流
 * 数据源：/api/market/events（明细，start/end 范围）与 /api/market/events/summary（聚合，before 游标）。
 */
import { defineComponent, onMounted, onBeforeUnmount, ref, computed } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, DatePicker, Empty, Popover, Select, Spin, Tabs, TabPane, Tag } from '@pkg/ui'
import { useModal } from '@pkg/core'
import type { RouteMeta } from '@/router/routeMeta'
import { changeTone, changeText } from '@/constants/market'
import { fetchEventImpacts, fetchEventSummary, type EventGranularity, type EventImpactRow, type EventSummaryBucket } from '@/api/market'
import SymbolTrendPopover from '../components/SymbolTrendPopover'
import EventDetailModal from './components/EventDetailModal'
import { realtimeClient } from '@/services/realtimeClient'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '事件时间轴',
  order: 30,
  requiresAuth: true,
  role: 'admin'
}

// 影响等级只留文案；色值收敛 common.scss 的 --market-*，DOM 经 data-impact/data-tone
// 由 index.scss 控色（.docs/11-12/代码审查问题修复需求.md P5）
const IMPACT_META: Record<string, { labelKey: string }> = {
  high: { labelKey: 'market.ui.impact.high' },
  medium: { labelKey: 'market.ui.impact.medium' },
  low: { labelKey: 'market.ui.impact.low' }
}

const GRANULARITY_KEY: Record<EventGranularity, string> = { day: 'day', week: 'week', month: 'month', quarter: 'quarter', year: 'year' }

const todayBeijing = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)
const shiftDay = (day: string, delta: number) => {
  const d = new Date(`${day}T00:00:00+08:00`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}
/** 桶起止只取日期部分（下钻按日范围查询明细） */
const dayOf = (iso: string | undefined) => (iso ? String(iso).slice(0, 10) : '')
/** 明细 analyzedAt 出口为 Sequelize UTC ISO（库存北京墙钟）——+8 还原北京墙钟显示，
 *  对齐 @pkg/core formatDate 口径（2026-11-11 实锤：getUTCHours 直显导致时间轴差 8 小时） */
const fmtTime = (iso: string) => {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16)
}
const num = (v: unknown) => Number(v) || 0

/** 标的区分色：djb2 hash → 12 色板取模（同标的恒定同色，不同标的不同色；色板见 index.scss，避开红/绿语义区） */
const symbolColorClass = (symbol: string) => {
  let hash = 5381
  for (let i = 0; i < symbol.length; i++) hash = ((hash * 33) ^ symbol.charCodeAt(i)) >>> 0
  return `event-timeline__snap-symbol--${hash % 12}`
}

export default defineComponent({
  name: 'MarketEventTimeline',
  setup() {
    const { t } = useI18n()
    const granularity = ref<EventGranularity>('day')

    // ---------- 日视图（明细） ----------
    const date = ref(todayBeijing())
    const impact = ref('')
    const direction = ref('')
    const dayLoading = ref(false)
    const dayRows = ref<EventImpactRow[]>([])
    const dayTotal = ref(0)
    const dayCurrent = ref(1)
    const DAY_SIZE = 50

    // ---------- 聚合视图（周/月/季/年） ----------
    const summaryLoading = ref(false)
    const buckets = ref<EventSummaryBucket[]>([])
    const beforeCursor = ref<string | null>(null)
    const summaryExhausted = ref(false)

    // ---------- 下钻 ----------
    const EVENT_DRILL_LIMIT = 100
    const drillTruncated = ref(false)
    const drill = ref<{ bucket: string; start: string; end: string; rows: EventImpactRow[]; loading: boolean } | null>(null)

    const loadDay = async () => {
      dayLoading.value = true
      try {
        const res = await fetchEventImpacts({
          date: date.value || undefined,
          impact: impact.value || undefined,
          direction: direction.value || undefined,
          current: dayCurrent.value,
          size: DAY_SIZE
        })
        if (res?.isSuccess()) {
          const data = res.getData()
          dayRows.value = data?.records ?? []
          dayTotal.value = data?.total ?? 0
        }
      } finally {
        dayLoading.value = false
      }
    }

    const loadSummary = async (append = false) => {
      summaryLoading.value = true
      try {
        const params: { granularity: EventGranularity; limit: number; before?: string } = { granularity: granularity.value, limit: 26 }
        if (!append && buckets.value.length) {
          // 切换粒度从当前游标重新开始
          beforeCursor.value = null
          summaryExhausted.value = false
        }
        if (append && beforeCursor.value) params.before = beforeCursor.value
        const res = await fetchEventSummary(params)
        if (res?.isSuccess()) {
          const raw = (res.getData() ?? []) as any[]
          const list = raw.map(b => ({
            bucket: b.bucket,
            startAt: b.startAt,
            endAt: b.endAt,
            total: num(b.total),
            high: num(b.high),
            medium: num(b.medium),
            low: num(b.low),
            bullish: num(b.bullish),
            bearish: num(b.bearish),
            neutral: num(b.neutral)
          }))
          buckets.value = append ? buckets.value.concat(list) : list
          const last = list.at(-1)
          beforeCursor.value = last ? last.startAt : null
          if (list.length === 0) summaryExhausted.value = true
        }
      } finally {
        summaryLoading.value = false
      }
    }

    /** Tabs 切换：v-model 已更新 granularity，这里只负责触发对应加载（注意不要做同粒度早退，
     *  否则 v-model 先行更新会让 loadSummary 永不执行——当日实锤 bug） */
    const onGranularityChange = () => {
      drill.value = null
      if (granularity.value === 'day') loadDay()
      else loadSummary(false)
    }

    const loadDrill = async (b: EventSummaryBucket) => {
      const start = dayOf(b.startAt)
      const end = dayOf(b.endAt)
      if (drill.value?.bucket === b.bucket && drill.value?.rows.length) {
        drill.value = null
        return
      }
      drill.value = { bucket: b.bucket, start, end, rows: [], loading: true }
      const res = await fetchEventImpacts({ start, end, size: EVENT_DRILL_LIMIT })
      if (drill.value && drill.value.bucket === b.bucket) {
        drill.value.loading = false
        const records = res?.isSuccess() ? res.getData()?.records ?? [] : []
        drill.value.rows = records
        // 后端单页上限 100：满页时提示可能截断（第一版不做下钻分页）
        drillTruncated.value = records.length >= EVENT_DRILL_LIMIT
      }
    }

    onMounted(loadDay)

    // T1-8 页内实时：事件判定完成即刷新（WS 无重放，退订靠 onBeforeUnmount；手动刷新兜底断线期丢事件）
    let unsubEvents: (() => void) | null = null
    onMounted(() => {
      unsubEvents = realtimeClient.subscribe(`market:events:${todayBeijing()}`, () => {
        void loadDay()
      })
    })
    onBeforeUnmount(() => {
      unsubEvents?.()
      unsubEvents = null
    })

    /** 级别分布条（三段横条） */
    const impactBar = (b: { high: number; medium: number; low: number }) => {
      const total = b.high + b.medium + b.low
      if (!total) return null
      return (
        <div class="event-timeline__bar">
          {/* width 为数据驱动尺寸（备案例外），色由 data-impact 进 scss */}
          {b.high > 0 && <div class="event-timeline__bar-seg" data-impact="high" style={{ width: `${(b.high / total) * 100}%` }} />}
          {b.medium > 0 && <div class="event-timeline__bar-seg" data-impact="medium" style={{ width: `${(b.medium / total) * 100}%` }} />}
          {b.low > 0 && <div class="event-timeline__bar-seg" data-impact="low" style={{ width: `${(b.low / total) * 100}%` }} />}
        </div>
      )
    }

    /** B1 后验追踪行：三档已有数据的取标的均值展示；全未回填不渲染（避免历史行噪音） */
    const renderFollow = (row: EventImpactRow) => {
      const tiers = [
        { label: 'T+1', list: row.followT1 },
        { label: 'T+3', list: row.followT3 },
        { label: 'T+5', list: row.followT5 }
      ].filter(d => Array.isArray(d.list))
      if (!tiers.length) return null
      const segs = tiers.map(d => {
        const list = d.list as Array<{ changePct: number }>
        if (!list.length) return `${d.label} --`
        const avg = list.reduce((a, b) => a + b.changePct, 0) / list.length
        return `${d.label} ${changeText(avg)}`
      })
      return (
        <div class="event-timeline__follow">
          <span class="event-timeline__follow-label">{t("market.detail.events.follow")}</span>
          {segs.map((s, i) => (
            <span key={i} class="event-timeline__follow-item">{s}</span>
          ))}
          <span class="event-timeline__follow-note">{t("market.detail.events.followNote")}</span>
        </div>
      )
    }

    /** 事件详情弹窗（§17.10 命令式；点卡片/信息卡名称进入） */
    let detailModal: { close?: () => void } | null = null
    const openDetail = (row: EventImpactRow) => {
      detailModal?.close?.()
      detailModal = useModal({
        title: t('market.ui.events.detailTitle'),
        width: 760,
        rootClassName: 'admin-event-detail-modal',
        content: () => <EventDetailModal impactId={row.id} onClose={() => detailModal?.close?.()} />,
        actions: () => <Button onClick={() => detailModal?.close?.()}>{t("common.close")}</Button>
      })
    }

    /** hover 信息卡（2026-11-16 事件详情弹窗需求 §5.1）：事件名 + 徽章行 + 标的 + 分析截断 */
    const renderPeek = (row: EventImpactRow) => {
      const evs = row.events ?? []
      const targets = row.targets ?? []
      return (
        <div class="event-peek">
          <div class="event-peek__titles" onClick={() => openDetail(row)}>
            {evs.length ? (
              evs.slice(0, 2).map((t, i) => (
                <div key={i} class="event-peek__title">{t}</div>
              ))
            ) : (
              <div class="event-peek__title event-peek__title--empty">{t("market.detail.events.noTitle")}</div>
            )}
            {evs.length > 2 && <span class="event-peek__more">{t("market.detail.events.moreN", { n: evs.length })}</span>}
          </div>
          <div class="event-peek__badges">
            <Tag color={row.direction === '中性' ? 'default' : row.direction === '利好' ? 'error' : 'success'}>{row.direction}</Tag>
            <span class="event-peek__impact" data-impact={row.impact}>{(IMPACT_META[row.impact] ? t(IMPACT_META[row.impact].labelKey) : row.impact)}</span>
            <span class="event-peek__time">{fmtTime(row.analyzedAt)}</span>
          </div>
          {targets.length > 0 && <div class="event-peek__targets">{targets.slice(0, 5).join('、')}</div>}
          {row.analysis && <div class="event-peek__analysis">{row.analysis}</div>}
          <div class="event-peek__hint" onClick={() => openDetail(row)}>{t("market.detail.events.viewFull")}</div>
        </div>
      )
    }

    /** 明细渲染（日视图与下钻共用；点卡片任意处进详情弹窗） */
    const renderRows = (rows: EventImpactRow[], withTime: boolean) =>
      rows.map(row => {
        const impactLabel = IMPACT_META[row.impact] ? t(IMPACT_META[row.impact].labelKey) : row.impact
        return (
          <div key={row.id} class="event-timeline__detail" onClick={() => openDetail(row)}>
            <div class="event-timeline__detail-head">
              {withTime && <span class="event-timeline__detail-time">{fmtTime(row.analyzedAt)}</span>}
              {/* Tag 状态预设只认 success/processing/error/default/warning——'danger' 非预设会被当自定义色值，
                  生成非法背景色 + 白字 → 白底白字不可读（2026-11-11 实锤）。利好=error(红)、利空=success(绿)符合 A 股红涨绿跌 */}
              <Tag color={row.direction === '中性' ? 'default' : row.direction === '利好' ? 'error' : 'success'}>{row.direction}</Tag>
              <span class="event-timeline__impact" data-impact={row.impact}>{impactLabel}</span>
              <span class="event-timeline__targets">{(row.targets ?? []).join('、')}</span>
            </div>
            <div class="event-timeline__analysis">{row.analysis}</div>
            {(row.targetsSnapshot ?? []).length > 0 && (
              <div class="event-timeline__snap">
                {(row.targetsSnapshot ?? []).map(s => (
                  <span key={s.symbol} class="event-timeline__snap-item" onClick={(e: Event) => e.stopPropagation()}>
                    {/* 2026-11-11 悬浮窗需求：hover 标的看多区间涨跌（组件内自管 loading/缓存）；
                        stopPropagation 防点标的误触详情弹窗 */}
                    <SymbolTrendPopover symbol={s.symbol} name={s.name}>
                      <span class={symbolColorClass(s.symbol)}>{s.symbol} {s.name}</span>
                    </SymbolTrendPopover>
                    <b data-change={changeTone(s.changePct)}>{changeText(s.changePct)}</b>
                  </span>
                ))}
              </div>
            )}
            {renderFollow(row)}
          </div>
        )
      })

    return () => (
      <div class="event-timeline">
        <Tabs v-model:activeKey={granularity.value} size="small" onChange={() => onGranularityChange()}>
          {(Object.keys(GRANULARITY_KEY) as EventGranularity[]).map(g => (
            <TabPane key={g} tab={t('market.ui.granularity.' + GRANULARITY_KEY[g])} />
          ))}
        </Tabs>

        {granularity.value === 'day' ? (
          <div class="event-timeline__day">
            <div class="event-timeline__filters">
              <Button size="small" onClick={() => { date.value = shiftDay(date.value, -1); dayCurrent.value = 1; loadDay() }}>{t("market.detail.events.prevDay")}</Button>
              <DatePicker
                class="event-timeline__control"
                value={date.value || undefined}
                valueFormat="YYYY-MM-DD"
                placeholder={t("market.ui.events.datePlaceholder")}
                allowClear
                onChange={(v: string) => { date.value = v ?? todayBeijing(); dayCurrent.value = 1; loadDay() }}
              />
              <Button size="small" disabled={date.value >= todayBeijing()} onClick={() => { date.value = shiftDay(date.value, 1); dayCurrent.value = 1; loadDay() }}>{t("market.detail.events.nextDay")}</Button>
              <Select
                class="event-timeline__control"
                value={impact.value || undefined}
                placeholder={t("market.ui.events.allLevels")}
                allowClear
                onChange={(v: string) => { impact.value = v ?? ''; dayCurrent.value = 1; loadDay() }}
                options={[
                  { value: 'high', label: t('market.ui.impact.high') },
                  { value: 'medium', label: t('market.ui.impact.medium') },
                  { value: 'low', label: t('market.ui.impact.low') }
                ]}
              />
              <Select
                class="event-timeline__control"
                value={direction.value || undefined}
                placeholder={t("market.ui.events.allDirections")}
                allowClear
                onChange={(v: string) => { direction.value = v ?? ''; dayCurrent.value = 1; loadDay() }}
                options={[
                  { value: '利好', label: t('market.ui.direction.bullish') },
                  { value: '利空', label: t('market.ui.direction.bearish') },
                  { value: '中性', label: t('market.ui.direction.neutral') }
                ]}
              />
              <span class="event-timeline__total">{t("market.detail.events.totalGroups", { n: dayTotal.value })}</span>
            </div>
            {dayLoading.value ? (
              <div class="event-timeline__loading"><Spin /></div>
            ) : dayRows.value.length === 0 ? (
              <Empty description={t("market.ui.events.noDayData")} />
            ) : (
              <div class="event-timeline__axis">
                {dayRows.value.map(row => (
                  <div key={row.id} class="event-timeline__item">
                    <div class="event-timeline__time">{fmtTime(row.analyzedAt)}</div>
                    <div class="event-timeline__dot" data-impact={row.impact} />
                    {/* 2026-11-16 需求 §5.1：hover 出信息卡，点名称/提示进详情弹窗 */}
                    <Popover
                      trigger="hover"
                      mouseEnterDelay={0.2}
                      placement="top"
                      overlayClassName="event-peek__overlay"
                      v-slots={{ content: () => renderPeek(row) }}
                    >
                      <div class="event-timeline__card">{renderRows([row], false)}</div>
                    </Popover>
                  </div>
                ))}
                <div class="event-timeline__pager">
                  <Button size="small" disabled={dayCurrent.value <= 1} onClick={() => { dayCurrent.value -= 1; loadDay() }}>{t("market.detail.events.prevPage")}</Button>
                  <span class="event-timeline__pager-info">{t("market.detail.events.pageInfo", { p: dayCurrent.value, n: dayTotal.value })}</span>
                  <Button size="small" disabled={dayCurrent.value * DAY_SIZE >= dayTotal.value} onClick={() => { dayCurrent.value += 1; loadDay() }}>{t("market.detail.events.nextPage")}</Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div class="event-timeline__summary">
            {summaryLoading.value && buckets.value.length === 0 ? (
              <div class="event-timeline__loading"><Spin /></div>
            ) : buckets.value.length === 0 ? (
              <Empty description={t("market.ui.events.noData")} />
            ) : (
              <div class="event-timeline__axis">
                {buckets.value.map(b => (
                  <div key={b.bucket} class="event-timeline__item">
                    <div class="event-timeline__time">{dayOf(b.startAt)}</div>
                    <div class="event-timeline__dot" data-impact={b.high > 0 ? 'high' : 'low'} />
                    <div class="event-timeline__card event-timeline__bucket">
                      <div class="event-timeline__bucket-head">
                        <span class="event-timeline__bucket-label">{b.bucket}</span>
                        <span class="event-timeline__bucket-range">{dayOf(b.startAt)} ~ {dayOf(b.endAt)}</span>
                        <span class="event-timeline__bucket-total">{t("market.detail.events.groupN", { n: b.total })}</span>
                      </div>
                      {impactBar(b)}
                      <div class="event-timeline__bucket-stats">
                        <span data-impact="high">{t("market.detail.events.impactHigh")} {b.high}</span>
                        <span data-impact="medium">{t("market.detail.events.impactMedium")} {b.medium}</span>
                        <span data-impact="low">{t("market.detail.events.impactLow")} {b.low}</span>
                        <span data-tone="up">{t("market.detail.events.toneBull")} {b.bullish}</span>
                        <span data-tone="down">{t("market.detail.events.toneBear")} {b.bearish}</span>
                      </div>
                      <Button size="small" onClick={() => loadDrill(b)}>
                        {drill.value?.bucket === b.bucket ? t('market.ui.events.collapseDetail') : t('market.ui.events.viewDetail')}
                      </Button>
                      {drill.value?.bucket === b.bucket && (
                        <div class="event-timeline__drill">
                          {drill.value!.loading ? (
                            <div class="event-timeline__loading"><Spin size={16} /></div>
                          ) : drill.value!.rows.length === 0 ? (
                            <Empty description={t("market.ui.events.noBucketDetail")} />
                          ) : (
                            <>
                              <div class="event-timeline__drill-rows">{renderRows(drill.value!.rows, true)}</div>
                              {drillTruncated.value && (
                                <div class="event-timeline__drill-note">
                                  {t("market.detail.events.drillNote", { n: EVENT_DRILL_LIMIT })}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                <div class="event-timeline__pager">
                  <Button size="small" disabled={summaryExhausted.value || summaryLoading.value} onClick={() => loadSummary(true)}>{t("market.detail.events.loadMore")}</Button>
                  {summaryExhausted.value && <span class="event-timeline__pager-info">{t("market.detail.events.reachedEarliest")}</span>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )
  }
})
