/**
 * 市场自选页（/admin/market/watch；2026-11-19 json-render 重构）
 * 功能：搜索基金 → 一键关注（写入订阅配置 pan_market 方向 watched=true）→
 * 关注清单实时涨跌（腾讯批量报价，30s 轮询）→ 点开持仓穿透（季报前十大 + 持仓股当日表现）。
 * 关注标的自动进入：盘中采集（pull useSubscription 动态口径）+ 异动敏感告警 + 研判 prompt 关注清单
 * （{{holdings.watchedText}} 动态引用）。写作口径为全局订阅配置（个人工具单管理员场景）。
 *
 * 【重构】关注清单渲染改为 json-render 声明式 spec 驱动（@pkg/json-render）：
 * - catalog/registry 见同目录 catalog.tsx；数据 → spec 见 spec.ts
 * - 页面只保留：数据获取与轮询、搜索联想（强交互，保留原生）、action handler、事件抽屉
 * - 布局由 spec 表达：auto-fill 紧凑网格 + 涨跌统计头 + 卡片内 text 操作
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Input, Drawer, Empty, Spin, Tag } from '@pkg/ui'
import { JSONUIProvider, Renderer } from '@pkg/json-render'
import type { RouteMeta } from '@/router/routeMeta'
import {
  getSubscription,
  putSubscription,
  searchSymbols,
  fetchSymbolQuote,
  fetchSymbolHoldings,
  fetchEventImpacts,
  type SymbolCandidate,
  type MarketSubscription,
  type MarketSymbol,
  type SymbolQuote,
  type FundHoldings,
  type EventImpactRow,
} from '@/api/market'
import { changeTone, changeText, symbolTypeOf } from '@/constants/market'
import { watchRegistry } from './catalog'
import { buildWatchSpec, type QuoteMapValue, type HoldingsState } from './spec'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '市场自选',
  order: 10,
  requiresAuth: true,
  role: 'admin'
}

/** 6 位基金代码 → tencent/sina 行情代码（5/6 开头 sh，其余 sz） */
const toQuoteCode = (code: string) => (['5', '6'].includes(code[0]) ? 'sh' + code : 'sz' + code)

export default defineComponent({
  name: 'MarketWatch',
  setup() {
    const { t } = useI18n()
    const loading = ref(true)
    const subscription = ref<MarketSubscription | null>(null)
    const searchKeyword = ref('')
    const searching = ref(false)
    const candidates = ref<SymbolCandidate[]>([])
    const quotes = ref<SymbolQuote[]>([])
    const quoteTimer = ref<ReturnType<typeof setInterval> | null>(null)
    const saving = ref(false)

    // ---------- 持仓穿透（json-render spec 状态） ----------
    const holdings = ref<HoldingsState>({ openCode: null, loading: false, data: null })

    /** 全部方向 watched 标的聚合（去重，带方向标签）——关注是全局语义，不限于单一方向池 */
    const watchedList = computed(() => {
      const seen = new Map<string, MarketSymbol & { directionKey: string; directionLabel: string }>()
      for (const d of subscription.value?.directions ?? []) {
        for (const s of d.symbols ?? []) {
          if (!s.watched) continue
          if (seen.has(s.code)) continue
          seen.set(s.code, { ...s, directionKey: d.key, directionLabel: d.label ?? d.key })
        }
      }
      return [...seen.values()]
    })
    /** code → 行情快照（spec 组装输入） */
    const quoteMap = computed<Record<string, QuoteMapValue>>(() => {
      const map: Record<string, QuoteMapValue> = {}
      for (const q of quotes.value) map[q.symbol.replace(/^(sh|sz|bj)/i, '')] = { price: q.price, changePct: q.changePct }
      return map
    })
    /** 关注清单声明式 spec（数据变化自动重建） */
    const watchSpec = computed(() => buildWatchSpec(watchedList.value, quoteMap.value, holdings.value))

    const loadSubscription = async () => {
      const res = await getSubscription()
      if (res?.isSuccess()) subscription.value = res.getData()
    }

    const refreshQuotes = async () => {
      const codes = watchedList.value.map(s => s.code).filter(c => /^\d{6}$/.test(c))
      if (!codes.length) return
      const res = await fetchSymbolQuote(codes.map(toQuoteCode))
      if (res?.isSuccess()) quotes.value = res.getData() ?? []
    }

    onMounted(async () => {
      await loadSubscription()
      await refreshQuotes()
      loading.value = false
      quoteTimer.value = setInterval(refreshQuotes, 30_000)
    })
    onBeforeUnmount(() => {
      if (quoteTimer.value) clearInterval(quoteTimer.value)
    })

    // ---------- 搜索联想（强交互，保留原生实现） ----------
    let searchTimer: ReturnType<typeof setTimeout> | null = null
    const onSearchInput = (value: string) => {
      searchKeyword.value = value
      if (searchTimer) clearTimeout(searchTimer)
      if (!value.trim()) {
        candidates.value = []
        return
      }
      searchTimer = setTimeout(async () => {
        searching.value = true
        const res = await searchSymbols(value.trim())
        searching.value = false
        if (res?.isSuccess()) candidates.value = res.getData() ?? []
      }, 300)
    }

    const isWatched = (code: string) => watchedList.value.some(s => s.code === code)

    const toggleWatch = async (candidate: SymbolCandidate) => {
      if (!subscription.value || saving.value) return
      saving.value = true
      try {
        const sub: MarketSubscription = JSON.parse(JSON.stringify(subscription.value))
        if (isWatched(candidate.code)) {
          // 全局取消：清除所有方向中该标的的 watched
          for (const d of sub.directions) {
            for (const s of d.symbols ?? []) {
              if (s.code === candidate.code) s.watched = false
            }
          }
        } else {
          // 新关注：统一写入 pan_market（全景池被盘中采集+异动监控全覆盖，不污染精选池语义）
          let pan = sub.directions.find(d => d.key === 'pan_market')
          if (!pan) {
            pan = { key: 'pan_market', label: '全市场ETF', benchmark: '', enabled: true, symbols: [], quoteSources: [], newsSources: [] }
            sub.directions.push(pan)
          }
          pan.symbols = pan.symbols ?? []
          const existing = pan.symbols.find(s => s.code === candidate.code)
          if (existing) {
            existing.watched = true
          } else {
            // #10：type 按候选推导（原硬编码 etf——股票被当 ETF 进持仓穿透白名单）
            pan.symbols.unshift({ code: candidate.code, name: candidate.name, type: symbolTypeOf(candidate.code, candidate.category), watched: true })
          }
        }
        const res = await putSubscription(sub)
        if (res?.isSuccess()) {
          subscription.value = res.getData() ?? sub
          candidates.value = []
          searchKeyword.value = ''
          await refreshQuotes()
        }
      } finally {
        saving.value = false
      }
    }

    // ---------- action handlers（spec on.press 派发落点） ----------
    const toggleHoldings = async (code: string) => {
      if (holdings.value.openCode === code) {
        holdings.value = { openCode: null, loading: false, data: null }
        return
      }
      holdings.value = { openCode: code, loading: true, data: null }
      const res = await fetchSymbolHoldings(code)
      holdings.value = { openCode: code, loading: false, data: res?.isSuccess() ? res.getData() : null }
    }

    // ---------- B2 标的事件回顾抽屉（保留原生 Drawer） ----------
    const eventsOpen = ref(false)
    const eventsLoading = ref(false)
    const eventsRows = ref<EventImpactRow[]>([])
    const eventsSymbol = ref<{ code: string; name: string }>({ code: '', name: '' })

    const openEvents = async (code: string, name: string) => {
      eventsSymbol.value = { code, name }
      eventsOpen.value = true
      eventsLoading.value = true
      const res = await fetchEventImpacts({ symbol: code, current: 1, size: 50 })
      eventsLoading.value = false
      eventsRows.value = res?.isSuccess() ? res.getData()?.records ?? [] : []
    }

    /** 抽屉事件行时间（analyzedAt 出口 UTC ISO → 北京墙钟，与时间轴页 fmtTime 同口径） */
    const fmtDrawerTime = (iso: string) => {
      const d = new Date(iso)
      return Number.isNaN(d.getTime()) ? iso : new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(5, 16).replace('T', ' ')
    }

    /** ActionProvider handlers：spec 的 on.press → 页面逻辑（JSONUIProvider 统一注入） */
    const actionHandlers: Record<string, (params?: Record<string, unknown>) => void> = {
      toggleHoldings: (params) => {
        const code = String(params?.code ?? '')
        if (code) void toggleHoldings(code)
      },
      openEvents: (params?: Record<string, unknown>) => {
        const code = String(params?.code ?? '')
        if (code) void openEvents(code, String(params?.name ?? code))
      },
      unfollow: (params?: Record<string, unknown>) => {
        const code = String(params?.code ?? '')
        if (!code || saving.value) return
        void toggleWatch({ code, name: String(params?.name ?? code), company: null, manager: null, category: null, jp: null })
      },
    }

    return () => (
      <div class="ice-market-watch jr-page">
        <div class="ice-market-watch__bar">
          <Input
            class="ice-market-watch__search"
            placeholder={t("market.ui.watch.searchPlaceholder")}
            value={searchKeyword.value}
            onInput={(e: Event) => onSearchInput((e.target as HTMLInputElement).value)}
            allowClear
          />
          <span class="ice-market-watch__hint">
            {t("market.detail.events.watch.hint")}
          </span>
        </div>

        {candidates.value.length > 0 && (
          <div class="ice-market-watch__candidates">
            {candidates.value.map(c => (
              <div key={c.code} class="ice-market-watch__candidate">
                <div class="ice-market-watch__candidate-info">
                  <span class="ice-market-watch__candidate-name">{c.name}</span>
                  <span class="ice-market-watch__candidate-code">{c.code}</span>
                </div>
                <button
                  class={`jr-follow-btn${isWatched(c.code) ? ' jr-follow-btn--active' : ''}`}
                  disabled={saving.value}
                  onClick={() => toggleWatch(c)}
                >
                  {isWatched(c.code) ? t('market.ui.watch.unfollow') : t('market.ui.watch.follow')}
                </button>
              </div>
            ))}
          </div>
        )}

        {loading.value ? (
          <div class="ice-market-watch__loading"><Spin /></div>
        ) : watchedList.value.length === 0 ? (
          <Empty description={t("market.ui.watch.empty")} />
        ) : (
          <JSONUIProvider registry={watchRegistry} handlers={actionHandlers}>
            <Renderer spec={watchSpec.value} registry={watchRegistry} />
          </JSONUIProvider>
        )}

        <Drawer
          title={t('market.ui.watch.eventsTitle', { name: eventsSymbol.value.name, code: eventsSymbol.value.code })}
          open={eventsOpen.value}
          onClose={() => { eventsOpen.value = false }}
          width={typeof window !== 'undefined' && window.innerWidth < 768 ? '90%' : 420}
        >
          {eventsLoading.value ? (
            <div class="ice-market-watch__loading"><Spin /></div>
          ) : eventsRows.value.length === 0 ? (
            <Empty description={t("market.ui.watch.noEvents")} />
          ) : (
            <div class="ice-market-watch__events">
              {eventsRows.value.map(row => (
                <div key={row.id} class="ice-market-watch__event-item">
                  <div class="ice-market-watch__event-head">
                    <span class="ice-market-watch__event-time">{fmtDrawerTime(row.analyzedAt)}</span>
                    <Tag color={row.direction === '中性' ? 'default' : row.direction === '利好' ? 'error' : 'success'}>{row.direction}</Tag>
                    <span class="ice-market-watch__event-impact">{t('market.ui.impact.' + (row.impact === 'high' ? 'high' : row.impact === 'medium' ? 'medium' : 'low'))}</span>
                  </div>
                  <div class="ice-market-watch__event-analysis">{row.analysis}</div>
                  {(row.targetsSnapshot ?? []).some(s => s.symbol === eventsSymbol.value.code) && (
                    <div class="ice-market-watch__event-snap">
                      {t("market.detail.events.watch.dayChange", { v: changeText(row.targetsSnapshot!.find(s => s.symbol === eventsSymbol.value.code)!.changePct) })}
                    </div>
                  )}
                </div>
              ))}
              <div class="ice-market-watch__events-note">{t("market.detail.events.watch.note")}</div>
            </div>
          )}
        </Drawer>
      </div>
    )
  }
})
