/**
 * 研判页（需求 §6 / 附录 C.9 #2）
 *
 * 方向 Tab × 命中统计行 + 双列研判时间线卡片：
 * action 大标签（红买/绿减/灰观望）+ 金额档 chip + 置信色点 + 理由折叠 + watchedFocus 逐标的段 + 回填结果。
 * HitCurve 命中曲线组件待 echarts 依赖解阻后补挂（C.7b，附录 C.9 #2）。
 */
import { defineComponent, onMounted, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Tabs, TabPane, Tag, message } from '@pkg/ui'
import { fetchHitStats, fetchHitBuckets, fetchOutlookList, type HitBuckets, type HitSummary, type HitTimelineItem, type MarketOutlookRow } from '@/api/market'
import { MARKET_DIRECTIONS, MARKET_DIRECTION_KEY, ACTION_META, CONVICTION_META, SLOT_META, changeText, hitMeta } from '@/constants/market'
import type { RouteMeta } from '@/router/routeMeta'
import HitCurve from './components/HitCurve'
import SymbolTrendPopover from '../components/SymbolTrendPopover'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '研判记录',
  order: 50,
  requiresAuth: true,
  role: 'admin'
}

export default defineComponent({
  name: 'MarketOutlook',
  setup() {
    // ---- 状态：方向 Tab / 研判列表 / 命中统计 / 聚合桶 / 分页 / 展开集 ----
    const { t } = useI18n();
    const activeKey = ref<string>(MARKET_DIRECTIONS[0].key)
    const records = ref<MarketOutlookRow[]>([])
    const summary = ref<HitSummary | null>(null)
    const timeline = ref<HitTimelineItem[]>([])
    const buckets = ref<HitBuckets | null>(null)
    const loading = ref(false)
    const current = ref(1)
    const size = ref(20)
    const total = ref(0)
    const expanded = ref<Set<number>>(new Set())

    // ---- 数据加载：列表 + 命中统计 + 分档聚合三路并行 ----
    const load = async () => {
      loading.value = true
      try {
        const [listRes, statRes, bucketRes] = await Promise.all([
          fetchOutlookList({ direction: activeKey.value, current: current.value, size: size.value }),
          fetchHitStats({ direction: activeKey.value, days: 60 }),
          fetchHitBuckets({ direction: activeKey.value })
        ])
        const listData = listRes?.getData()
        if (listData) {
          records.value = listData.records
          total.value = listData.total
        }
        const statData = statRes?.getData()
        if (statData) {
          summary.value = statData.summary
          timeline.value = statData.timeline
        } else {
          message.error(t('market.ui.outlook.statFail'))
        }
        const bucketData = bucketRes?.getData()
        if (bucketData) {
          buckets.value = bucketData
        }
      } finally {
        loading.value = false
      }
    }
    onMounted(() => void load())

    // ---- 交互：方向切换 / 翻页 / 理由展开 ----
    const handleTabChange = (key: string) => {
      activeKey.value = key
      current.value = 1
      expanded.value = new Set()
      void load()
    }

    const handlePageChange = (page: number) => {
      current.value = page
      void load()
    }

    const toggleExpand = (id: number) => {
      const next = new Set(expanded.value)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      expanded.value = next
    }

    // ---- 渲染辅助：实际涨跌色 / 单条研判卡片 ----
    const actualClass = (v: number | null) =>
      v === null || v === undefined || v === 0
        ? 'ice-market-outlook__actual'
        : v > 0
          ? 'ice-market-outlook__actual ice-market-outlook__actual--up'
          : 'ice-market-outlook__actual ice-market-outlook__actual--down'

    const renderCard = (row: MarketOutlookRow) => {
      const action = ACTION_META[row.action] ?? { label: row.action, labelKey: '', color: 'default' }
      const conviction = CONVICTION_META[row.conviction] ?? { label: row.conviction, labelKey: '', color: 'default' }
      const hit = hitMeta(row.hit)
      const open = expanded.value.has(row.id)
      return (
        <div class="ice-market-outlook__card" key={row.id}>
          <div class="ice-market-outlook__card-head">
            <span class="ice-market-outlook__date">{row.tradeDate}</span>
            <Tag>{SLOT_META[row.slot] ? t(SLOT_META[row.slot].labelKey) : row.slot}</Tag>
            <Tag color={hit.color}>{hit.labelKey ? t(hit.labelKey) : hit.label}</Tag>
            {row.actualChangePct !== null && (
              <span class={actualClass(row.actualChangePct)}>{t("market.detail.events.outlook.actual", { v: changeText(row.actualChangePct) })}</span>
            )}
          </div>
          <div class="ice-market-outlook__card-body">
            <Tag class="ice-market-outlook__action" color={action.color}>
              {action.labelKey ? t(action.labelKey) : action.label}
            </Tag>
            {row.amountSuggestion !== null && <span class="ice-market-outlook__amount">{t("market.detail.events.outlook.yuan", { v: row.amountSuggestion })}</span>}
            <span class="ice-market-outlook__conviction" data-conviction={row.conviction}>
              {t("market.detail.events.outlook.conviction", { v: conviction.labelKey ? t(conviction.labelKey) : conviction.label })}
            </span>
          </div>
          {(row.watchedFocus?.length ?? 0) > 0 && (
            <div class="ice-market-outlook__focus">
              {row.watchedFocus!.map(f => (
                <div class="ice-market-outlook__focus-item" key={f.symbol}>
                  <SymbolTrendPopover symbol={f.symbol}>
                    <span class="ice-market-outlook__focus-symbol">{f.symbol}</span>
                  </SymbolTrendPopover>
                  <span class="ice-market-outlook__focus-conclusion">{f.conclusion ?? '-'}</span>
                </div>
              ))}
            </div>
          )}
          {row.reasons && (
            <div class="ice-market-outlook__reasons">
              <Button type="text" size="small" onClick={() => toggleExpand(row.id)}>
                {open ? t('market.ui.outlook.collapseReason') : t('market.ui.outlook.expandReason')}
              </Button>
              {open && <div class="ice-market-outlook__reasons-text">{row.reasons}</div>}
            </div>
          )}
          {row.riskNotes && <div class="ice-market-outlook__risk">{t("market.detail.events.outlook.risk", { v: row.riskNotes })}</div>}
        </div>
      )
    }

    // ---- 主渲染：方向 Tab / 命中统计 / 命中曲线 / 分档桶 / 时间线 / 分页 ----
    return () => (
      <div class="ice-market-outlook">
        <Tabs v-model:activeKey={activeKey.value} onChange={handleTabChange}>
          {MARKET_DIRECTIONS.map(d => (
            <TabPane key={d.key} tab={t(MARKET_DIRECTION_KEY[d.key] ?? d.label)} />
          ))}
        </Tabs>
        {summary.value && (
          <div class="ice-market-outlook__stats">
            <div class="ice-market-outlook__stat ice-market-outlook__stat--rate">
              <span class="ice-market-outlook__stat-num">{summary.value.hitRate === null ? '--' : `${summary.value.hitRate}%`}</span>
              <span class="ice-market-outlook__stat-label">{t("market.detail.events.outlook.hitRate")}</span>
            </div>
            <div class="ice-market-outlook__stat">
              <span class="ice-market-outlook__stat-num">{summary.value.hitCount}</span>
              <span class="ice-market-outlook__stat-label">{t("market.detail.events.outlook.hit")}</span>
            </div>
            <div class="ice-market-outlook__stat">
              <span class="ice-market-outlook__stat-num">{summary.value.missCount}</span>
              <span class="ice-market-outlook__stat-label">{t("market.detail.events.outlook.miss")}</span>
            </div>
            <div class="ice-market-outlook__stat">
              <span class="ice-market-outlook__stat-num">{summary.value.pendingCount}</span>
              <span class="ice-market-outlook__stat-label">{t("market.detail.events.outlook.pendingFill")}</span>
            </div>
            <div class="ice-market-outlook__stat">
              <span class="ice-market-outlook__stat-num">{summary.value.holdCount}</span>
              <span class="ice-market-outlook__stat-label">{t("market.detail.events.outlook.watch")}</span>
            </div>
          </div>
        )}
        {timeline.value.length > 0 && (
          <div class="ice-market-outlook__curve">
            <div class="ice-market-outlook__curve-title">{t("market.detail.events.outlook.curveTitle")}</div>
            <HitCurve timeline={timeline.value} />
          </div>
        )}
        {buckets.value && (
          <div class="ice-market-outlook__buckets">
            <div class="ice-market-outlook__curve-title">{t("market.detail.events.outlook.bucketTitle", { baseline: buckets.value.baselineRandom })}</div>
            {(['byAction', 'byConviction', 'byDirection'] as const).map(group => (
              <div key={group} class="ice-market-outlook__bucket-group">
                <span class="ice-market-outlook__bucket-label">
                  {group === 'byAction' ? t('market.ui.outlook.byAction') : group === 'byConviction' ? t('market.ui.outlook.byConviction') : t('market.ui.outlook.byDirection')}
                </span>
                {Object.entries(buckets.value![group]).map(([key, b]) => (
                  <span key={key} class="ice-market-outlook__bucket-item">
                    {t("market.detail.events.outlook.rounds", { key, n: b.total })}{' '}
                    <b class="ice-market-outlook__bucket-rate" data-rate={b.hitRate === null ? 'na' : b.hitRate >= buckets.value!.baselineRandom ? 'good' : 'bad'}>
                      {b.hitRate === null ? '--' : b.hitRate + '%'}
                    </b>
                  </span>
                ))}
                {Object.keys(buckets.value![group]).length === 0 && <span class="ice-market-outlook__bucket-item">{t("market.detail.events.outlook.noData")}</span>}
              </div>
            ))}
          </div>
        )}
        <div class="ice-market-outlook__timeline">
          {records.value.map(renderCard)}
          {records.value.length === 0 && !loading.value && (
            <div class="ice-market-outlook__empty">{t("market.detail.events.outlook.empty")}</div>
          )}
        </div>
        {total.value > size.value && (
          <div class="ice-market-outlook__pager">
            <Button size="small" disabled={current.value <= 1} onClick={() => handlePageChange(current.value - 1)}>
              {t("market.detail.events.outlook.prevPage")}
            </Button>
            <span class="ice-market-outlook__pager-text">
              {current.value} / {Math.ceil(total.value / size.value)}
            </span>
            <Button size="small" disabled={current.value >= Math.ceil(total.value / size.value)} onClick={() => handlePageChange(current.value + 1)}>
              {t("market.detail.events.outlook.nextPage")}
            </Button>
          </div>
        )}
      </div>
    )
  }
})
