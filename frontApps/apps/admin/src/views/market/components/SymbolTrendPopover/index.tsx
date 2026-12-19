/**
 * 标的区间涨跌悬浮窗（2026-11-11 需求 .docs/11-11/标的区间涨跌悬浮窗需求.md）
 *
 * hover/click 标的 → Popover 展示 7 档区间涨跌（近一周~创立以来）+ 近一年 sparkline。
 * 会话级缓存（模块 Map）：同标的二次触发零请求秒开。
 * 样式见同目录 index.scss；去 AI 味口径：单列、功能色仅红涨/绿跌/灰、无渐变装饰。
 */
import { defineComponent, ref } from 'vue'
import { bridgeT } from "@pkg/utils";
import { Button, Popover, Spin } from '@pkg/ui'
import { useModal } from '@pkg/core'
import { fetchSymbolHistoryStats, type SymbolHistoryStats } from '@/api/market'
import { changeTone, changeText } from '@/constants/market'
import SymbolDetailModal from '../SymbolDetailModal'
import './index.scss'

/** 会话缓存：symbol → 统计（页面级单例，切页自然释放） */
const statsCache = new Map<string, SymbolHistoryStats>()

/** 涨跌幅文案（null/无值 → --） */
const pctText = (v: number | null | undefined): string => (v === null || v === undefined ? '--' : changeText(v))
/** 起止日期压缩展示：只显示月-日 */
const rangeDates = (start?: string, end?: string): string => {
  if (!start || !end) return ''
  return `${start.slice(5).replace('-', '/')}~${end.slice(5).replace('-', '/')}`
}

/** sparkline：收盘序列 → polyline points（viewBox 0 0 100 24 归一化） */
const sparkPoints = (series: Array<{ close: number | null }>): string => {
  const vals = series.map(s => s.close).filter((v): v is number => v !== null)
  if (vals.length < 2) return ''
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  return vals.map((v, i) => `${((i / (vals.length - 1)) * 100).toFixed(2)},${(24 - ((v - min) / span) * 22 - 1).toFixed(2)}`).join(' ')
}

export default defineComponent({
  name: 'SymbolTrendPopover',
  props: {
    symbol: { type: String, required: true },
    name: { type: String, default: '' },
    /** hover 触发（PC 默认）；click 用于移动端/自选页 */
    trigger: { type: String as () => 'hover' | 'click', default: 'hover' },
    /** 弹出方向（默认 top：不遮挡下方文字，窄屏不溢出） */
    placement: { type: String as () => 'top' | 'right' | 'bottom' | 'left', default: 'top' }
  },
  setup(props, { slots }) {
    // ---- 浮层状态：加载 / 失败 / 历史统计 ----
    const loading = ref(false)
    const failed = ref(false)
    const stats = ref<SymbolHistoryStats | null>(null)

    // ---- 数据加载：按标的拉历史统计（含失败态）----
    const load = async () => {
      if (stats.value) return
      const cached = statsCache.get(props.symbol)
      if (cached) {
        stats.value = cached
        return
      }
      loading.value = true
      failed.value = false
      const res = await fetchSymbolHistoryStats(props.symbol)
      loading.value = false
      const data = res?.isSuccess() ? res.getData() : null
      if (data) {
        stats.value = data
        statsCache.set(props.symbol, data)
      } else {
        failed.value = true // 失败态明确呈现（reqToast 已弹错误原因，不做静默兜底）
      }
    }

    /** 点名称 → 标的详情弹窗（2026-11-16 标的详情弹窗需求 §5.1；三页共用入口） */
    // ---- 详情弹窗：从浮层打开完整历史明细 ----
    let detailModal: { close?: () => void } | null = null
    const openDetail = () => {
      detailModal?.close?.()
      detailModal = useModal({
        title: bridgeT("market.ui.symbolDetail.title", { name: props.name || props.symbol }),
        width: 760,
        rootClassName: 'admin-symbol-detail-modal',
        content: () => (
          <SymbolDetailModal
            symbol={props.symbol}
            name={props.name}
            onClose={() => detailModal?.close?.()}
          />
        ),
        actions: () => <Button onClick={() => detailModal?.close?.()}>{bridgeT("common.close")}</Button>
      })
    }

    /** 内容渲染（Popover content 渲染函数，惰性求值） */
    // ---- 内容渲染：统计摘要 / 迷你走势 / 主渲染 ----
    const renderContent = () => {
      if (loading.value) {
        return <div class="symbol-trend__loading"><Spin size={16} /></div>
      }
      if (failed.value) {
        return <div class="symbol-trend__empty">{bridgeT("market.trend.fetchFail")}</div>
      }
      if (!stats.value) {
        return <div class="symbol-trend__empty">{bridgeT("market.trend.empty")}</div>
      }
      const s = stats.value
      const pts = sparkPoints(s.series ?? [])
      return (
        <div class="symbol-trend">
          <div class="symbol-trend__head">
            {/* 点名称 → 标的详情弹窗（2026-11-16 需求 §5.1）；stopPropagation 不干扰 Popover */}
            <span
              class="symbol-trend__title symbol-trend__title--link"
              onClick={(e: Event) => { e.stopPropagation(); openDetail() }}
            >
              {props.symbol} {props.name || s.name}
            </span>
            <span class="symbol-trend__price">
              {s.latest.close !== null ? s.latest.close.toFixed(3) : '--'}
              <i>{bridgeT("market.trend.yearClose", { date: s.latest.date?.slice(5).replace('-', '/') })}</i>
            </span>
          </div>
          <div class="symbol-trend__rows">
            {s.ranges.map(r => (
              <div key={r.key} class="symbol-trend__row">
                <span class="symbol-trend__label">{r.label}</span>
                <span class="symbol-trend__dates">{r.sufficient ? rangeDates(r.startDate, r.endDate) : bridgeT('market.ui.insufficient')}</span>
                <span class="symbol-trend__pct" data-change={r.sufficient ? changeTone(r.changePct) : undefined}>
                  {r.sufficient ? pctText(r.changePct) : '--'}
                </span>
              </div>
            ))}
          </div>
          {pts && (
            <div class="symbol-trend__spark-wrap">
              <svg class="symbol-trend__spark" viewBox="0 0 100 24" preserveAspectRatio="none">
                <polyline points={pts} fill="none" stroke="currentColor" stroke-width={1.5} vector-effect="non-scaling-stroke" />
              </svg>
              <span class="symbol-trend__spark-label">{bridgeT("market.trend.yearLabel")}</span>
            </div>
          )}
          <div class="symbol-trend__note">{bridgeT("market.trend.note")}</div>
          <div class="symbol-trend__detail-link" onClick={() => openDetail()}>{bridgeT("market.trend.detailLink")}</div>
        </div>
      )
    }

    return () => (
      <Popover
        trigger={props.trigger}
        mouseEnterDelay={props.trigger === 'hover' ? 0.2 : 0}
        placement={props.placement}
        overlayClassName="symbol-trend__overlay"
        onOpenChange={(open: boolean) => {
          if (open) void load()
        }}
        v-slots={{ content: renderContent }}
      >
        {slots.default?.()}
      </Popover>
    )
  }
})
