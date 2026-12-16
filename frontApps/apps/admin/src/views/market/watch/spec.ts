/**
 * 市场自选页 spec 构建（2026-11-19 重构）
 *
 * 数据（订阅清单 + 实时行情 + 持仓穿透状态）→ json-render flat spec。
 * spec 是纯 JSON 声明：布局结构、可见性（holdingsOpen）、行内事件（on.press action）
 * 全部在 spec 里表达，页面组件只负责提供数据与 action handler。
 *
 * 交互映射：
 * - 卡片头部点击 → toggleHoldings（展开/收起持仓穿透）
 * - 持仓穿透 / 事件回顾 / 取消关注 → CardAction 的 on.press 派发对应 action
 */
import type { Spec } from '@pkg/json-render'
import type { MarketSymbol } from '@/api/market'
import type { FundHoldings } from '@/api/market'

/** 行情快照（code → quote 片段） */
export interface QuoteMapValue {
  price: number | null
  changePct: number | null
}

/** 持仓穿透展开状态（仅一个卡在展开） */
export interface HoldingsState {
  openCode: string | null
  loading: boolean
  data: FundHoldings | null
}

/** watchedList 聚合行（与页面 computed 保持同形） */
export type WatchedItem = MarketSymbol & { directionKey: string; directionLabel: string }

/**
 * 构建 watch 页关注清单 spec
 * @param items 聚合后的关注标的
 * @param quotes code → 行情
 * @param holdings 持仓穿透状态
 */
export const buildWatchSpec = (
  items: WatchedItem[],
  quotes: Record<string, QuoteMapValue>,
  holdings: HoldingsState,
): Spec => {
  const elements: Spec['elements'] = {}
  const cardKeys: string[] = []

  for (const s of items) {
    const q = quotes[s.code]
    const open = holdings.openCode === s.code
    const holdingsKey = `holdings-${s.code}`
    const key = `card-${s.code}`

    // 持仓穿透面板（仅展开的卡片挂载）
    if (open) {
      const h = holdings.data
      elements[holdingsKey] = {
        type: 'HoldingsPanel',
        props: {
          fundName: h?.name ?? null,
          reportDate: h?.reportDate ?? null,
          loading: holdings.loading,
          hasData: !holdings.loading && !!h && h.code === s.code && h.holdings.length > 0,
          rows:
            h && h.code === s.code
              ? h.holdings.map(r => ({ code: r.code, name: r.name, ratioPct: r.ratioPct, changePct: r.changePct }))
              : [],
        },
      }
    }

    elements[key] = {
      type: 'WatchCard',
      props: {
        code: s.code,
        name: s.name ?? s.code,
        directionLabel: s.directionLabel,
        price: q?.price ?? null,
        changePct: q?.changePct ?? null,
        holdingsOpen: open,
      },
      // 头部点击切换持仓穿透（整个 head 区域可点，沿用旧交互语义）
      on: { press: { action: 'toggleHoldings', params: { code: s.code } } },
      slots: {
        holdings: open ? [holdingsKey] : [],
        actions: [
          `act-holdings-${s.code}`,
          `act-events-${s.code}`,
          `act-unfollow-${s.code}`,
        ],
      },
    }

    elements[`act-holdings-${s.code}`] = {
      type: 'CardAction',
      props: { label: open ? '收起持仓' : '持仓穿透', labelKey: open ? 'market.ui.watch.collapseHoldings' : 'market.ui.watch.holdings', action: 'toggleHoldings', code: s.code },
      on: { press: { action: 'toggleHoldings', params: { code: s.code } } },
    }
    elements[`act-events-${s.code}`] = {
      type: 'CardAction',
      props: { label: '事件回顾', labelKey: 'market.ui.watch.events', action: 'openEvents', code: s.code },
      on: { press: { action: 'openEvents', params: { code: s.code, name: s.name ?? s.code } } },
    }
    elements[`act-unfollow-${s.code}`] = {
      type: 'CardAction',
      props: { label: '取消关注', labelKey: 'market.ui.watch.unfollow', action: 'unfollow', code: s.code, danger: true },
      on: { press: { action: 'unfollow', params: { code: s.code, name: s.name ?? s.code } } },
    }

    cardKeys.push(key)
  }

  // 涨跌统计
  const pcts = items.map(s => quotes[s.code]?.changePct ?? null)
  const upCount = pcts.filter(v => v !== null && v > 0).length
  const downCount = pcts.filter(v => v !== null && v < 0).length
  const flatCount = pcts.length - upCount - downCount

  elements['watch-grid'] = {
    type: 'WatchGrid',
    props: { upCount, downCount, flatCount },
    children: cardKeys,
  }

  return { root: 'watch-grid', elements }
}
