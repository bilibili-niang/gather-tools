/**
 * 跨源对比表（需求 §6 SourceCompare 的表格实现）
 *
 * 同 tradeDate+symbol 聚合多源快照：行 = 标的×日期，列 = 各源收盘/涨跌幅；
 * 用于人工核对源间偏差（全源并采互为备份，§5）。
 */
import { computed, defineComponent, type PropType } from 'vue'
import { useI18n } from "vue-i18n";
import { Table } from '@pkg/ui'
import { SOURCE_NAME_META, sourceName, changeText } from '@/constants/market'
import type { MarketQuoteRow } from '@/api/market'

interface CompareCell {
  close: number | null
  changePct: number | null
}

export default defineComponent({
  name: 'MarketSourceCompare',
  props: {
    records: { type: Array as PropType<MarketQuoteRow[]>, default: () => [] }
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 派生分组：行=tradeDate+symbol，列=出现过的来源 + 主渲染 ----
    /** 行 = tradeDate+symbol；列 = 出现过的源 */
    const grouped = computed(() => {
      const rows = new Map<string, { tradeDate: string; symbol: string; name: string; cells: Record<string, CompareCell> }>()
      const sources = new Set<string>()
      for (const r of props.records) {
        const key = `${r.tradeDate}|${r.symbol}`
        if (!rows.has(key)) {
          rows.set(key, { tradeDate: r.tradeDate, symbol: r.symbol, name: r.symbolName ?? '', cells: {} })
        }
        rows.get(key)!.cells[r.source] = { close: r.close, changePct: r.changePct }
        sources.add(r.source)
      }
      const multi = Array.from(rows.values()).filter(r => Object.keys(r.cells).length > 1)
      return { rows: multi, sources: Array.from(sources) }
    })

    return () => {
      const { rows, sources } = grouped.value
      if (rows.length === 0) {
        return <div class="ice-source-compare__empty">{t("market.detail.events.compare.empty")}</div>
      }
      return (
        <Table
          class="ice-source-compare"
          dataSource={rows}
          rowKey={(r: { tradeDate: string; symbol: string }) => `${r.tradeDate}|${r.symbol}`}
          pagination={false}
          scroll={{ x: 1200 }}
          columns={[
            { dataIndex: 'tradeDate', title: t('market.ui.col.date'), width: 110 },
            { dataIndex: 'symbol', title: t('market.ui.col.symbol'), width: 110 },
            {
              dataIndex: 'name',
              title: t('market.ui.col.name'),
              minWidth: 140,
              customRender: ({ text }: { text: string }) => text || '-'
            },
            ...sources.map(s => ({
              dataIndex: s,
              title: sourceName(s, t),
              width: 170,
              customRender: ({ record }: { record: { cells: Record<string, CompareCell> } }) => {
                const cell = record.cells[s]
                if (!cell) return <span class="ice-source-compare__miss">{t("market.detail.events.compare.miss")}</span>
                return (
                  <span class="ice-source-compare__cell">
                    {cell.close === null ? '-' : Number(cell.close).toFixed(4)}
                    <em
                      class="ice-source-compare__pct"
                      data-change={cell.changePct !== null && cell.changePct > 0 ? 'up' : cell.changePct !== null && cell.changePct < 0 ? 'down' : 'flat'}
                    >
                      {changeText(cell.changePct)}
                    </em>
                  </span>
                )
              }
            }))
          ]}
        />
      )
    }
  }
})
