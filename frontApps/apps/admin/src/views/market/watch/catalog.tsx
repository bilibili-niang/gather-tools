/**
 * 市场自选页 json-render catalog + registry（2026-11-19 重构）
 *
 * 页面渲染改为 json-render 声明式 spec 驱动（@pkg/json-render）：
 * - catalog：声明 WatchGrid / WatchCard / CardAction / HoldingsPanel 四个组件 + 三个 action
 * - registry：h() 函数实现，复用 @pkg/ui 与既有 SymbolTrendPopover
 * - buildWatchSpec：数据 → spec JSON（见同目录 spec.ts）
 *
 * 设计口径（替换原 2 列大卡 + 三按钮 foot 的旧布局）：
 * - auto-fill 紧凑网格（最小 300px），卡片信息密度提升
 * - 持仓穿透改为卡片内 head 点击展开（沿用旧交互）+ 链接式 text 按钮
 * - 涨跌语义色沿用 data-change 档位（红涨绿跌，.docs/11-12 P5）
 */
import { h } from 'vue'
import { defineCatalog, defineRegistry, schema, z } from '@pkg/json-render'
import { Tag, Button, Empty, Spin } from '@pkg/ui'
import { changeTone, changeText } from '@/constants/market'
import { bridgeT } from '@pkg/utils'
import type { FundHoldings } from '@/api/market'
import SymbolTrendPopover from '../components/SymbolTrendPopover'

// ============ catalog：组件与 action 契约 ============

export const watchCatalog = defineCatalog(schema, {
  components: {
    /** 关注清单网格容器（auto-fill 网格由 registry 样式实现） */
    WatchGrid: {
      props: z.object({
        /** 涨家数 */
        upCount: z.number(),
        /** 跌家数 */
        downCount: z.number(),
        /** 平盘/无行情家数 */
        flatCount: z.number(),
      }),
      slots: ['default'],
      description: '关注标的网格容器，头部带涨跌统计徽章',
    },
    /** 单个关注标的卡片 */
    WatchCard: {
      props: z.object({
        code: z.string(),
        name: z.string(),
        /** 方向池标签（科技/全市场ETF 等） */
        directionLabel: z.string(),
        /** 最新价（null = 行情未就绪） */
        price: z.number().nullable(),
        /** 涨跌幅 % */
        changePct: z.number().nullable(),
        /** 持仓穿透面板是否展开 */
        holdingsOpen: z.boolean(),
      }),
      slots: ['default', 'actions', 'holdings'],
      description: '关注标的卡片：名称可点开区间涨跌悬浮窗，头部点击切换持仓穿透',
    },
    /** 卡片操作按钮（text 链接式） */
    CardAction: {
      props: z.object({
        label: z.string(),
        /** i18n key（AM 批）：优先经 bridgeT 解析，缺省回退 label */
        labelKey: z.string().optional(),
        /** danger 红字语义（取消关注） */
        danger: z.boolean().optional(),
        /** 关联的 action 名（registry 里据此派发） */
        action: z.string(),
        /** action 参数：标的代码 */
        code: z.string(),
      }),
      description: '卡片行内 text 操作按钮',
    },
    /** 持仓穿透面板（展开区） */
    HoldingsPanel: {
      props: z.object({
        /** 基金名（后端返回） */
        fundName: z.string().nullable(),
        /** 报告期 */
        reportDate: z.string().nullable(),
        loading: z.boolean(),
        /** 是否有持仓披露（false = 债券/货币类空态） */
        hasData: z.boolean(),
        /** 前十大持仓行 */
        rows: z.array(z.object({
          code: z.string(),
          name: z.string(),
          ratioPct: z.number().nullable(),
          changePct: z.number().nullable(),
        })),
      }),
      description: '基金季报前十大持仓 + 当日表现面板',
    },
  },
  actions: {
    /** 切换持仓穿透展开 */
    toggleHoldings: { description: '切换标的持仓穿透面板展开状态', params: z.object({ code: z.string() }) },
    /** 打开事件回顾抽屉 */
    openEvents: { description: '打开标的事件回顾抽屉', params: z.object({ code: z.string(), name: z.string() }) },
    /** 取消关注 */
    unfollow: { description: '取消关注该标的', params: z.object({ code: z.string(), name: z.string() }) },
  },
})

// ============ registry：组件实现 ============

/** 涨跌档位 → data-change 属性（色值由页面 scss 的 --market-* 控制） */
const toneOf = (v: number | null) => ({ 'data-change': changeTone(v) })

export const { registry: watchRegistry } = defineRegistry(watchCatalog, {
  components: {
    WatchGrid: ({ props, children }) =>
      h('div', { class: 'jr-watch-grid' }, [
        h('div', { class: 'jr-watch-grid__stats' }, [
          h('span', { class: 'jr-watch-grid__stat' }, [
            h('span', { class: 'jr-watch-grid__stat-num', ...toneOf(props.upCount > 0 ? 1 : 0) }, String(props.upCount)),
            bridgeT('market.ui.watch.up'),
          ]),
          h('span', { class: 'jr-watch-grid__stat' }, [
            h('span', { class: 'jr-watch-grid__stat-num', ...toneOf(props.downCount > 0 ? -1 : 0) }, String(props.downCount)),
            bridgeT('market.ui.watch.down'),
          ]),
          h('span', { class: 'jr-watch-grid__stat jr-watch-grid__stat--flat' }, bridgeT('market.ui.watch.flat', { n: props.flatCount })),
          h('span', { class: 'jr-watch-grid__hint' }, bridgeT('market.ui.watch.gridHint')),
        ]),
        h('div', { class: 'jr-watch-grid__list' }, children ?? []),
      ]),

    WatchCard: ({ props, slots, on }) => {
      // 头部点击派发 spec 声明的 on.press（toggleHoldings）；名称点击 stopPropagation 防误触
      const press = on('press')
      return h('div', { class: 'jr-watch-card' }, [
        h('div', { class: 'jr-watch-card__head', onClick: () => press.emit() }, [
          h('div', { class: 'jr-watch-card__id' }, [
            h(
              SymbolTrendPopover,
              { symbol: props.code, name: props.name, trigger: 'click' },
              { default: () => h('span', { onClick: (e: Event) => e.stopPropagation() }, props.name) },
            ),
            h('span', { class: 'jr-watch-card__code' }, [props.code, h(Tag, { class: 'jr-watch-card__dir' }, () => props.directionLabel)]),
          ]),
          h('div', { class: 'jr-watch-card__quote', ...toneOf(props.changePct) }, [
            h('span', { class: 'jr-watch-card__price' }, props.price === null ? '--' : props.price.toFixed(3)),
            h('span', { class: 'jr-watch-card__pct' }, props.changePct === null ? '--' : changeText(props.changePct)),
          ]),
        ]),
        props.holdingsOpen ? h('div', { class: 'jr-watch-card__holdings' }, slots.holdings?.()) : null,
        h('div', { class: 'jr-watch-card__foot' }, slots.actions?.()),
      ])
    },

    CardAction: ({ props, on }) => {
      const handle = on('press')
      return h(
        Button,
        {
          size: 'small',
          type: 'text',
          danger: props.danger === true,
          onClick: () => handle.emit(),
        },
        () => (props.labelKey ? bridgeT(props.labelKey) : props.label),
      )
    },

    HoldingsPanel: ({ props }) => {
      if (props.loading) {
        return h('div', { class: 'jr-holdings__loading' }, h(Spin, { size: 16 }))
      }
      if (!props.hasData) {
        return h(Empty, { description: bridgeT('market.ui.watch.noHoldings'), imageStyle: { height: '48px' } })
      }
      return h('div', { class: 'jr-holdings' }, [
        h('div', { class: 'jr-holdings__meta' }, bridgeT('market.ui.watch.holdingsMeta', { name: props.fundName ?? '', date: props.reportDate ?? bridgeT('market.ui.watch.unknownPeriod') })),
        h('div', { class: 'jr-holdings__row jr-holdings__row--head' }, [h('span', null, bridgeT('market.ui.watch.stock')), h('span', null, bridgeT('market.ui.watch.ratio')), h('span', null, bridgeT('market.ui.watch.today'))]),
        ...props.rows.map(r =>
          h('div', { key: r.code, class: 'jr-holdings__row' }, [
            h('span', null, r.name),
            h('span', null, r.ratioPct === null ? '--' : `${r.ratioPct}%`),
            h('span', { ...toneOf(r.changePct) }, changeText(r.changePct)),
          ]),
        ),
        h('div', { class: 'jr-holdings__note' }, bridgeT('market.ui.watch.holdingsNote')),
      ])
    },
  },
  // action stub：真实 handler 由页面经 JSONUIProvider handlers 注入（ActionProvider 上下文），
  // registry 侧仅满足 defineRegistry 的条件必填约束
  actions: {
    toggleHoldings: async () => {},
    openEvents: async () => {},
    unfollow: async () => {},
  },
})

/** holdings 行类型（buildWatchSpec 组装用） */
export type HoldingsRow = FundHoldings['holdings'][number]
