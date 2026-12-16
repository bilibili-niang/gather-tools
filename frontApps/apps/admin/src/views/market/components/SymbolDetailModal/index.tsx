/**
 * 标的详情弹窗内容（.docs/11-16/标的详情弹窗需求.md §5.2 A~E 五分区）
 *
 * 入口：SymbolTrendPopover hover 卡点名称（market 三页共用）。
 * 弹窗壳由入口侧 useModal 命令式承载（§17.10）；本组件并行拉三个既有接口：
 * history-stats（快照现价/7档区间/近一年序列）、quote/daily 单日快照（OHLCV）、
 * events?symbol=（关联事件）。任一失败 → 失败态 + 重试（reqToast 已弹原因）。
 * 走势为自绘 SVG（sparkline 同思路放大：切档 + 高低点标注 + 52 周位置条）。
 */
import { defineComponent, onMounted, ref, type PropType } from "vue";
import { Button, Radio, Spin, Tag } from "@pkg/ui";
import {
  fetchEventImpacts,
  fetchQuoteDailySnapshot,
  fetchSymbolHistoryStats,
  type EventImpactRow,
  type MarketQuoteRow,
  type SymbolHistoryStats,
} from "@/api/market";
import { changeTone, changeText } from "@/constants/market";
import "./index.scss";
import { bridgeT } from "@pkg/utils";

/** 走势切档（按自然日回看，锚点 = 序列最新交易日） */
const CHART_RANGES = [
  { key: "1m", label: bridgeT("market.ui.range.month", { n: 1 }), days: 31 },
  { key: "3m", label: bridgeT("market.ui.range.month", { n: 3 }), days: 92 },
  { key: "6m", label: bridgeT("market.ui.range.month", { n: 6 }), days: 184 },
  { key: "1y", label: bridgeT("market.ui.range.year", { n: 1 }), days: 366 },
] as const;
type ChartRangeKey = (typeof CHART_RANGES)[number]["key"];

const IMPACT_LABEL: Record<string, string> = { high: bridgeT("market.ui.impact.high"), medium: bridgeT("market.ui.impact.medium"), low: bridgeT("market.ui.impact.low") };

/** 与事件详情/时间轴同口径：Sequelize UTC ISO → 北京墙钟（2026-11-11 实锤坑） */
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16);
};
const fmtDate = (iso: string) => (iso ? String(iso).slice(5).replace("-", "/") : "");

/** 量额缩写：1.23亿 / 4567.89万（元/股同口径） */
const fmtAmount = (v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "--";
  const abs = Math.abs(v);
  if (abs >= 1e8) return bridgeT("market.ui.amount.yi", { v: (v / 1e8).toFixed(2) });
  if (abs >= 1e4) return bridgeT("market.ui.amount.wan", { v: (v / 1e4).toFixed(2) });
  return String(v);
};

/** YYYY-MM-DD 字符串减 N 自然日（UTC 解析避免本地时区偏移） */
const minusDays = (dateStr: string, days: number): string => {
  const t = new Date(`${dateStr}T00:00:00Z`).getTime() - days * 86400 * 1000;
  return new Date(t).toISOString().slice(0, 10);
};

type SeriesPoint = { date: string; close: number | null };

export default defineComponent({
  name: "SymbolDetailModal",
  props: {
    symbol: { type: String, required: true },
    name: { type: String, default: "" },
    onClose: { type: Function as PropType<() => void>, required: false },
  },
  setup(props) {
    const stats = ref<SymbolHistoryStats | null>(null);
    const snapshot = ref<MarketQuoteRow | null>(null);
    const events = ref<EventImpactRow[]>([]);
    const loading = ref(true);
    const failed = ref(false);
    const chartRange = ref<ChartRangeKey>("1y");

    const load = async () => {
      loading.value = true;
      failed.value = false;
      const [s, q, e] = await Promise.all([
        fetchSymbolHistoryStats(props.symbol),
        fetchQuoteDailySnapshot(props.symbol),
        fetchEventImpacts({ symbol: props.symbol, current: 1, size: 10 }),
      ]);
      loading.value = false;
      if (s?.isSuccess() && q?.isSuccess() && e?.isSuccess()) {
        stats.value = s.getData();
        snapshot.value = q.getData()?.records?.[0] ?? null;
        events.value = e.getData()?.records ?? [];
      } else {
        failed.value = true; // 任一接口失败整体失败态（reqToast 已弹原因，不做静默兜底）
      }
    };
    onMounted(load);

    return { stats, snapshot, events, loading, failed, chartRange, load, props };
  },
  render() {
    if (this.loading) {
      return (
        <div class="symbol-detail__loading">
          <Spin />
        </div>
      );
    }
    if (this.failed || !this.stats) {
      return (
        <div class="symbol-detail__failed">
          <span>{bridgeT("market.detail.fetchFail")}</span>
          <Button size="small" onClick={() => void this.load()}>
            {bridgeT("market.detail.retry")}
          </Button>
        </div>
      );
    }

    const stats = this.stats;
    const snap = this.snapshot;
    const displayName = this.name || stats.name || this.symbol;
    const series = (stats.series ?? []).filter((p): p is SeriesPoint => Boolean(p.date) && p.close !== null && Number.isFinite(Number(p.close)));

    // ---------- C 走势切档 ----------
    const anchor = series.length ? series[series.length - 1].date : "";
    const rangeCfg = CHART_RANGES.find((r) => r.key === this.chartRange) ?? CHART_RANGES[3];
    const sliced = anchor ? series.filter((p) => p.date >= minusDays(anchor, rangeCfg.days)) : [];
    const closes = sliced.map((p) => Number(p.close));
    const hi = closes.length ? Math.max(...closes) : 0;
    const lo = closes.length ? Math.min(...closes) : 0;
    const last = closes.length ? closes[closes.length - 1] : 0;
    const hiIdx = closes.indexOf(hi);
    const loIdx = closes.indexOf(lo);
    // 52 周位置分位：全年零波动（span=0）为退化输入，置 0 防除零（非兜底分支）
    const span52 = hi - lo;
    const posPct = span52 > 0 ? ((last - lo) / span52) * 100 : 0;

    // SVG 归一化（viewBox 640×180，内边距留轴标签）
    const chartOk = sliced.length >= 2;
    const padL = 48;
    const padR = 14;
    const padT = 18;
    const padB = 26;
    const plotW = 640 - padL - padR;
    const plotH = 180 - padT - padB;
    const yMin = chartOk ? lo : 0;
    const yMax = chartOk ? hi : 1;
    const ySpan = yMax - yMin || 1;
    const ptOf = (i: number, v: number) => {
      const x = padL + (sliced.length === 1 ? plotW / 2 : (i / (sliced.length - 1)) * plotW);
      const y = padT + plotH - ((v - yMin) / ySpan) * plotH;
      return { x, y };
    };
    const polyPoints = chartOk
      ? closes.map((v, i) => {
          const { x, y } = ptOf(i, v);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(" ")
      : "";
    const xLabelIdx = chartOk ? [0, Math.floor((sliced.length - 1) / 2), sliced.length - 1] : [];
    const hiPt = chartOk ? ptOf(hiIdx, hi) : null;
    const loPt = chartOk ? ptOf(loIdx, lo) : null;

    const directionColor = (v: number | null | undefined) => changeTone(v);

    return (
      <div class="symbol-detail">
        {/* A 当日快照条 */}
        <section class="symbol-detail__snap">
          <div class="symbol-detail__snap-main">
            <span class="symbol-detail__price">{stats.latest.close !== null ? Number(stats.latest.close).toFixed(3) : "--"}</span>
            {snap ? (
              <span class="symbol-detail__snap-change" data-change={directionColor(snap.changePct)}>
                {changeText(snap.changePct)}
              </span>
            ) : (
              <span class="symbol-detail__snap-change symbol-detail__snap-change--none">--</span>
            )}
            <span class="symbol-detail__snap-date">{bridgeT("market.detail.snapClose", { date: stats.latest.date })}</span>
          </div>
          {snap ? (
            <div class="symbol-detail__snap-grid">
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvOpen")}</i>{snap.open !== null ? Number(snap.open).toFixed(3) : "--"}</span>
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvHigh")}</i><b data-change="up">{snap.high !== null ? Number(snap.high).toFixed(3) : "--"}</b></span>
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvLow")}</i><b data-change="down">{snap.low !== null ? Number(snap.low).toFixed(3) : "--"}</b></span>
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvPrevClose")}</i>{snap.prevClose !== null ? Number(snap.prevClose).toFixed(3) : "--"}</span>
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvVolume")}</i>{fmtAmount(snap.volume)}</span>
              <span class="symbol-detail__kv"><i>{bridgeT("market.detail.kvTurnover")}</i>{fmtAmount(snap.turnover)}</span>
            </div>
          ) : (
            <div class="symbol-detail__empty">{bridgeT("market.detail.snapEmpty")}</div>
          )}
        </section>

        {/* B 区间涨跌矩阵 */}
        <section class="symbol-detail__section">
          <h4 class="symbol-detail__section-title">{bridgeT("market.detail.rangeTitle")}</h4>
          <table class="symbol-detail__table">
            <thead>
              <tr>
                <th>{bridgeT("market.detail.rangeCol")}</th>
                <th>{bridgeT("market.detail.rangeSpan")}</th>
                <th class="symbol-detail__col-num">{bridgeT("market.detail.rangePct")}</th>
              </tr>
            </thead>
            <tbody>
              {stats.ranges.map((r) => (
                <tr key={r.key}>
                  <td>{r.label}</td>
                  <td class="symbol-detail__range-dates">
                    {r.sufficient && r.startDate && r.endDate ? `${fmtDate(r.startDate)}~${fmtDate(r.endDate)}` : "--"}
                  </td>
                  <td class="symbol-detail__col-num" data-change={r.sufficient ? directionColor(r.changePct) : undefined}>
                    {r.sufficient ? changeText(r.changePct) : bridgeT("market.ui.insufficient")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* C 时间走势 */}
        <section class="symbol-detail__section">
          <h4 class="symbol-detail__section-title">
            {bridgeT("market.detail.trendLineTitle")}
            <Radio.Group
              class="symbol-detail__range-switch"
              value={this.chartRange}
              size="small"
              buttonStyle="solid"
              onChange={(e: { target: { value: ChartRangeKey } }) => {
                this.chartRange = e.target.value;
              }}
            >
              {CHART_RANGES.map((r) => (
                <Radio.Button key={r.key} value={r.key}>
                  {r.label}
                </Radio.Button>
              ))}
            </Radio.Group>
          </h4>
          {chartOk ? (
            <>
              <div class="symbol-detail__chart-wrap">
                <svg class="symbol-detail__chart" viewBox="0 0 640 180">
                  <polyline class="symbol-detail__line" points={polyPoints} fill="none" vector-effect="non-scaling-stroke" />
                  {hiPt && (
                    <g>
                      <circle class="symbol-detail__dot-hi" cx={hiPt.x} cy={hiPt.y} r="3.5" />
                      <text class="symbol-detail__label-hi" x={Math.min(hiPt.x + 6, 640 - 90)} y={Math.max(hiPt.y - 6, 12)}>
                        {bridgeT("market.detail.svgHigh", { v: hi.toFixed(3), d: fmtDate(sliced[hiIdx].date) })}
                      </text>
                    </g>
                  )}
                  {loPt && (
                    <g>
                      <circle class="symbol-detail__dot-lo" cx={loPt.x} cy={loPt.y} r="3.5" />
                      <text class="symbol-detail__label-lo" x={Math.min(loPt.x + 6, 640 - 90)} y={Math.min(loPt.y + 14, 180 - 6)}>
                        {bridgeT("market.detail.svgLow", { v: lo.toFixed(3), d: fmtDate(sliced[loIdx].date) })}
                      </text>
                    </g>
                  )}
                  {xLabelIdx.map((i) => (
                    <text
                      key={i}
                      class="symbol-detail__label-x"
                      x={ptOf(i, closes[i]).x}
                      y={180 - 8}
                      text-anchor={i === 0 ? "start" : i === sliced.length - 1 ? "end" : "middle"}
                    >
                      {fmtDate(sliced[i].date)}
                    </text>
                  ))}
                  <text class="symbol-detail__label-y" x={4} y={padT + 8} text-anchor="start">
                    {yMax.toFixed(3)}
                  </text>
                  <text class="symbol-detail__label-y" x={4} y={padT + plotH} text-anchor="start">
                    {yMin.toFixed(3)}
                  </text>
                </svg>
              </div>
              {/* 52 周高低位置条：游标位置为数据驱动（备案例外，对齐 event-timeline__bar-seg 先例） */}
              <div class="symbol-detail__pos">
                <span class="symbol-detail__pos-end">{bridgeT("market.detail.posLow", { v: lo.toFixed(3) })}</span>
                <div class="symbol-detail__pos-track">
                  <i class="symbol-detail__pos-mark" style={{ left: `${posPct.toFixed(1)}%` }} />
                </div>
                <span class="symbol-detail__pos-end">{bridgeT("market.detail.posHigh", { v: hi.toFixed(3) })}</span>
                <span class="symbol-detail__pos-now" data-change={directionColor(closes.length ? last - closes[0] : null)}>
                  {bridgeT("market.detail.posNow", { v: last.toFixed(3), p: posPct.toFixed(0) })}
                </span>
              </div>
            </>
          ) : (
            <div class="symbol-detail__empty">{bridgeT("market.detail.seriesShort")}</div>
          )}
        </section>

        {/* D 关联事件 */}
        <section class="symbol-detail__section">
          <h4 class="symbol-detail__section-title">{bridgeT("market.detail.eventsTitle", { n: this.events.length })}</h4>
          {this.events.length ? (
            <div class="symbol-detail__events">
              {this.events.map((ev) => (
                <div key={ev.id} class="symbol-detail__event">
                  <span class="symbol-detail__event-time">{fmtTime(ev.analyzedAt)}</span>
                  <Tag color={ev.direction === "中性" ? "default" : ev.direction === "利好" ? "error" : "success"}>
                    {ev.direction}
                  </Tag>
                  <span class="symbol-detail__event-impact" data-impact={ev.impact}>
                    {IMPACT_LABEL[ev.impact] ?? ev.impact}
                  </span>
                  <span class="symbol-detail__event-analysis">{ev.analysis || (ev.events ?? [])[0] || ""}</span>
                </div>
              ))}
            </div>
          ) : (
            <div class="symbol-detail__empty">{bridgeT("market.detail.eventsEmpty")}</div>
          )}
        </section>

        {/* E 数据源脚注 */}
        <footer class="symbol-detail__source">
          {bridgeT("market.detail.disclaimer")}
        </footer>
      </div>
    );
  },
});
