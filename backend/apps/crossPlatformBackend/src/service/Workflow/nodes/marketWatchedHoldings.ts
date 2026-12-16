/**
 * 关注标的持仓穿透节点（2026-11-10 移动端加关注需求）
 *
 * 对订阅配置全部 watched ETF 逐个拉季报前十大持仓 + 持仓股当日行情，聚合为可读统计文本
 * 注入研判 prompt——「重点标的的重点分析」：不只看 ETF 自身价格，还看它持仓的一篮子股票
 * 当日表现（哪家权重股在拖累/贡献）。季度披露有滞后，研判参考口径。
 *
 * 单只失败容忍：非股票型基金（如国债 ETF 无股票持仓披露）解析为空属真实数据状态，
 * 记入 failed 列表继续其余，不算错误。
 */
import type { NodeExecutor } from '../types'
import MarketService from '@/service/Market/MarketService'

export const marketWatchedHoldingsNode: NodeExecutor = {
  type: 'marketWatchedHoldings',
  name: '关注标的持仓穿透',
  icon: 'Layers',
  group: 'data',
  outputHint: '{ stats, covered, failed }',
  configSchema: [
    { key: 'topShow', label: '每只展示前几大持仓股', type: 'number', defaultValue: 5 }
  ],
  async run(ctx) {
    const topShow = Math.max(3, Math.min(Number(ctx.config.topShow) || 5, 10))
    const service = new MarketService()
    const sub = await service.getSubscription()

    const watchedEtf = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched && s?.type === 'etf').map(s => ({ code: String(s.code), name: String(s.name ?? s.code) })))
    // 全部 watched 标的清单文本（含非 ETF）——供 llm prompt「关注标的逐个结论」行动态引用
    const watchedAll = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => `${s.code} ${s.name ?? s.code}`))
    const watchedText = watchedAll.join('、')
    if (!watchedEtf.length) {
      return { stats: '（无 watched ETF 标的，跳过持仓穿透）', watchedText, covered: 0, failed: [] }
    }

    const lines: string[] = []
    const failed: Array<{ code: string; reason: string }> = []
    for (const target of watchedEtf) {
      try {
        const detail = await service.getFundHoldings(target.code)
        const withChange = detail.holdings.filter(h => h.changePct !== null)
        const avg = withChange.length ? withChange.reduce((a, h) => a + (h.changePct ?? 0), 0) / withChange.length : null
        const up = withChange.filter(h => (h.changePct ?? 0) > 0).length
        const down = withChange.length - up
        const sorted = [...withChange].sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0))
        const show = sorted.slice(0, topShow)
        const fmt = (h: { name: string; changePct: number | null }) =>
          `${h.name} ${h.changePct === null ? '--' : (h.changePct > 0 ? '+' : '') + h.changePct.toFixed(2) + '%'}`
        const ratioSum = detail.holdings.reduce((a, h) => a + (h.ratioPct ?? 0), 0)
        lines.push(
          `【${target.code} ${target.name}｜${detail.reportDate ?? '未知报告期'} 前十大（合计占净值 ${ratioSum.toFixed(1)}%）】` +
            `持仓股当日均值 ${avg === null ? '--' : (avg > 0 ? '+' : '') + avg.toFixed(2) + '%'}（涨 ${up}/跌 ${down}）；` +
            `权重股表现（按涨跌排序前${show.length}）：${show.map(fmt).join('、')}`
        )
      } catch (e) {
        failed.push({ code: target.code, reason: String((e as any)?.message ?? e).slice(0, 80) })
      }
    }

    const stats = lines.length
      ? lines.join('\n')
      : '（watched 标的均无股票持仓披露——债券/货币类基金不适用持仓穿透）'
    return { stats, watchedText, covered: lines.length, failed }
  }
}
