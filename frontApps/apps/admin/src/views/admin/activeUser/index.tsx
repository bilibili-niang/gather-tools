/**
 * 真人活跃看板（方案 .docs/12-03/真人活跃看板方案.md）
 *
 * 回答「是否真的有真人在用」：只认登录态业务行为（播放心跳/点赞收藏/评论），
 * 按 userId 跨表去重得 DAU/WAU/MAU，公开接口请求一律不计。
 * 布局：趋势长度切换 + 刷新 → 四张摘要卡 → 折线趋势 → 口径说明。
 * 标题由 routeMeta 单一数据源提供，页内不重复渲染页面标题。
 */
import { defineComponent, computed, onMounted, ref } from 'vue'
import { bridgeT } from '@pkg/utils'
import { Button, Segmented } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import { fetchActiveUserOverview, type ActiveUserOverview } from '@/api/adminActiveUser'
import ActiveTrendChart from './components/ActiveTrendChart'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '真人活跃看板',
  order: 55,
  requiresAuth: true,
  role: 'admin'
}

const DAY_OPTIONS = [
  { label: '7 天', value: 7 },
  { label: '14 天', value: 14 },
  { label: '30 天', value: 30 },
  { label: '90 天', value: 90 }
] as const

export default defineComponent({
  name: 'AdminActiveUser',
  setup() {
    // ---- 页面状态：概览数据 / 加载态 / 时间窗口（天数）/ 趋势数据派生 ----
    const overview = ref<ActiveUserOverview | null>(null)
    const loading = ref(false)
    const days = ref<number>(30)
    const trendPoints = computed(() => overview.value?.daily ?? [])

    // ---- 数据加载：按时间窗口拉取真人活跃概览（登录态行为，跨表去重） ----
    const load = async () => {
      loading.value = true
      try {
        const res = await fetchActiveUserOverview(days.value)
        overview.value = res?.getData() ?? null
      } finally {
        loading.value = false
      }
    }

    onMounted(() => void load())

    // ---- 渲染辅助：四张摘要卡（DAU/WAU/MAU/窗口总数） ----
    const renderSummary = (data: ActiveUserOverview) => {
      const cards = [
        { key: 'dau', label: bridgeT('activeUser.cards.dau', '今日真人活跃'), value: data.dau, hint: bridgeT('activeUser.cards.dauHint', '今日去重') },
        { key: 'wau', label: bridgeT('activeUser.cards.wau', '近 7 日真人活跃'), value: data.wau, hint: bridgeT('activeUser.cards.wauHint', '7 日去重') },
        { key: 'mau', label: bridgeT('activeUser.cards.mau', '近 30 日真人活跃'), value: data.mau, hint: bridgeT('activeUser.cards.mauHint', '30 日去重') },
        { key: 'total', label: bridgeT('activeUser.cards.total', '近 {days} 天真人总数', { days: days.value }), value: data.totalActiveUsers, hint: bridgeT('activeUser.cards.totalHint', '窗口去重') }
      ]
      return (
        <div class="active-user-summary">
          {cards.map(card => (
            <div class="active-user-card" key={card.key}>
              <span class="active-user-card-label">{card.label}</span>
              <span class="active-user-card-value">{card.value}</span>
              <span class="active-user-card-hint">{card.hint}</span>
            </div>
          ))}
        </div>
      )
    }

    // ---- 渲染辅助：空态 / 摘要 + 趋势图 + 口径说明 ----
    const renderBody = () => {
      if (!overview.value) {
        return (
          <div class="active-user-empty">
            {loading.value
              ? bridgeT('common.loading', '加载中…')
              : bridgeT('activeUser.empty', '暂无真人活跃数据')}
          </div>
        )
      }
      const data = overview.value
      const allZero = !data.dau && !data.wau && !data.mau && !data.totalActiveUsers
      return (
        <>
          {renderSummary(data)}
          {allZero && (
            <div class="active-user-nodata">
              {bridgeT('activeUser.noData', '所选时间窗口内没有真人活跃记录')}
            </div>
          )}
          <div class="active-user-chart-panel">
            <ActiveTrendChart points={trendPoints.value} />
          </div>
          <div class="active-user-note">
            {bridgeT(
              'activeUser.note',
              '口径：仅统计登录态业务行为（播放心跳 / 点赞收藏 / 评论），按用户跨表去重；公开页面请求、注册登录动作与后台操作不计入。日界按北京时间。'
            )}
          </div>
        </>
      )
    }

    // ---- 主渲染：工具栏（窗口切换 + 刷新）→ 内容区 ----
    return () => (
      <div class="active-user-page">
        <div class="active-user-toolbar">
          <Segmented
            value={days.value}
            onUpdate:value={val => {
              const next = DAY_OPTIONS.find(opt => opt.value === val)?.value
              if (next === undefined) return
              days.value = next
              void load()
            }}
            options={DAY_OPTIONS.map(opt => ({ label: opt.label, value: opt.value }))}
          />
          <Button size="small" loading={loading.value} onClick={() => void load()}>
            {bridgeT('activeUser.refresh', '刷新')}
          </Button>
        </div>
        {renderBody()}
      </div>
    )
  }
})
