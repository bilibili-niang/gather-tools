/**
 * 事件详情弹窗内容（.docs/11-16/事件详情弹窗需求.md §5.2 A~F 六分区）
 *
 * 弹窗壳由父页 useModal 命令式承载（§17.10），本组件只负责内容：
 * 打开即拉 GET /market/events/:id/detail——
 * A 判定摘要 / B 判定内容 / C 当日快照 / D 后验追踪 / E 关联原文 / F 元信息溯源。
 * 空态口径见需求 §8（未回填 / 无关联标的 / 无匹配原文 / 无事件标题）。
 */
import { defineComponent, onMounted, ref, type PropType } from "vue";
import { useRouter } from "vue-router";
import { Button, Spin, Tag } from "@pkg/ui";
import {
  fetchEventDetail,
  type EventImpactDetail,
} from "@/api/market";
import { changeTone, changeText } from "@/constants/market";
import "./index.scss";
import { bridgeT } from "@pkg/utils";

const IMPACT_LABEL: Record<string, string> = {
  high: bridgeT("market.ui.impact.high"),
  medium: bridgeT("market.ui.impact.medium"),
  low: bridgeT("market.ui.impact.low"),
};

/** 命中分档徽章文案（与 MarketService T2-10 口径一致）；色走 data-hit 进 scss */
const HIT_LEVEL_META: Record<string, string> = {
  strong: "strong ≥1%",
  normal: "normal ≥0.3%",
  weak: bridgeT("market.ui.hitLevel.weak"),
  miss: bridgeT("market.ui.hitLevel.miss"),
  flat: bridgeT("market.ui.hitLevel.flat"),
};

/** 与页面 fmtTime 同口径：Sequelize UTC ISO → 北京墙钟 HH:mm（2026-11-11 实锤坑） */
const fmtTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(11, 16);
};
const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Date(d.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
};

type FollowItem = { symbol: string; name: string; changePct: number };

export default defineComponent({
  name: "EventDetailModal",
  props: {
    impactId: { type: Number, required: true },
    onClose: { type: Function as PropType<() => void>, required: false },
  },
  setup(props) {
    // ---- 详情状态：加载态 / 失败态 / 跳转运行页 ----
    const router = useRouter();
    const detail = ref<EventImpactDetail | null>(null);
    const loading = ref(true);
    const failed = ref(false);

    // ---- 数据加载：按事件 id 拉影响详情（含失败态）----
    const load = async () => {
      loading.value = true;
      failed.value = false;
      const res = await fetchEventDetail(props.impactId);
      loading.value = false;
      if (res?.isSuccess()) {
        detail.value = res.getData();
      } else {
        failed.value = true; // 失败态明确呈现（reqToast 已弹原因，不做静默兜底）
      }
    };
    onMounted(load);

    /** F 区：跳工作流运行详情（先关弹窗再跳，避免路由切换后弹层残留） */
    // ---- 跳转：查看关联运行实例 ----
    const goRun = () => {
      const runId = detail.value?.impact.sourceRunId;
      if (!runId) return;
      props.onClose?.();
      void router.push({
        path: "/workflow/run-detail",
        query: { runId: String(runId) },
      });
    };

    return { detail, loading, failed, load, goRun };
  },
  render() {
    if (this.loading) {
      return (
        <div class="event-detail__loading">
          <Spin />
        </div>
      );
    }
    if (this.failed || !this.detail) {
      return (
        <div class="event-detail__failed">
          <span>{bridgeT("market.detail.events.fetchFail")}</span>
          <Button size="small" onClick={() => void this.load()}>
            {bridgeT("market.detail.retry")}
          </Button>
        </div>
      );
    }
    const { impact, news } = this.detail;
    const events: string[] = Array.isArray(impact.events) ? impact.events : [];
    const snapshot = Array.isArray(impact.targetsSnapshot)
      ? impact.targetsSnapshot
      : [];
    const targets: string[] = Array.isArray(impact.targets)
      ? impact.targets
      : [];

    // D 区：三档后验按标的对齐成表行（同一批 snapshotSymbols 回填，行以并集为准）
    const tiers = [
      { key: "t1", label: "T+1", list: impact.followT1 },
      { key: "t3", label: "T+3", list: impact.followT3 },
      { key: "t5", label: "T+5", list: impact.followT5 },
    ];
    const followPending = impact.followT1 === null && !impact.followFilledAt;
    const followEmpty = Array.isArray(impact.followT1) && impact.followT1.length === 0;
    const rowMap = new Map<string, { name: string; t1?: number; t3?: number; t5?: number }>();
    const put = (list: FollowItem[] | null, field: "t1" | "t3" | "t5") => {
      if (!Array.isArray(list)) return;
      for (const it of list) {
        const row = rowMap.get(it.symbol) ?? { name: it.name };
        row[field] = it.changePct;
        rowMap.set(it.symbol, row);
      }
    };
    put(impact.followT1, "t1");
    put(impact.followT3, "t3");
    put(impact.followT5, "t5");
    const followRows = [...rowMap.entries()].map(([symbol, row]) => ({ symbol, ...row }));
    const avgOf = (field: "t1" | "t3" | "t5") => {
      const vals = followRows
        .map((r) => r[field])
        .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      if (!vals.length) return null;
      return vals.reduce((a, b) => a + b, 0) / vals.length;
    };

    return (
      <div class="event-detail">
        {/* A 判定摘要 */}
        <header class="event-detail__head">
          <div class="event-detail__titles">
            {events.length ? (
              events.map((t, i) => (
                <div key={i} class="event-detail__title-item">
                  {t}
                </div>
              ))
            ) : (
              <div class="event-detail__title-item event-detail__title-item--empty">
                {bridgeT("market.detail.events.noTitle")}
              </div>
            )}
          </div>
          <div class="event-detail__badges">
            <Tag
              color={
                impact.direction === "中性"
                  ? "default"
                  : impact.direction === "利好"
                    ? "error"
                    : "success"
              }
            >
              {impact.direction}
            </Tag>
            <span class="event-detail__impact" data-impact={impact.impact}>
              {IMPACT_LABEL[impact.impact] ?? impact.impact}
            </span>
            <span class="event-detail__time">
              {impact.tradeDate} {fmtTime(impact.analyzedAt)}
            </span>
            {impact.promptVersion && (
              <span class="event-detail__ver">{impact.promptVersion}</span>
            )}
          </div>
        </header>

        {/* B 判定内容 */}
        <section class="event-detail__section">
          <h4 class="event-detail__section-title">{bridgeT("market.detail.events.verdictTitle")}</h4>
          <p class="event-detail__analysis">
            {impact.analysis || bridgeT("market.ui.events.noAnalysis")}
          </p>
          {targets.length > 0 && (
            <div class="event-detail__targets">
              {targets.map((t, i) => (
                <span key={i} class="event-detail__target-chip">
                  {t}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* C 当日快照 */}
        <section class="event-detail__section">
          <h4 class="event-detail__section-title">{bridgeT("market.detail.events.snapTitle")}</h4>
          {snapshot.length ? (
            <table class="event-detail__table">
              <thead>
                <tr>
                  <th>{bridgeT("market.detail.events.thSymbol")}</th>
                  <th>{bridgeT("market.detail.events.thName")}</th>
                  <th class="event-detail__col-num">{bridgeT("market.detail.events.thDayChange")}</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.map((s) => (
                  <tr key={s.symbol}>
                    <td>{s.symbol}</td>
                    <td>{s.name}</td>
                    <td
                      class="event-detail__col-num"
                      data-change={changeTone(s.changePct)}
                    >
                      {changeText(s.changePct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div class="event-detail__empty">{bridgeT("market.detail.events.noSnap")}</div>
          )}
        </section>

        {/* D 后验追踪 */}
        <section class="event-detail__section">
          <h4 class="event-detail__section-title">
            {bridgeT("market.detail.events.postTrackTitle")}
            {impact.hitLevel && (
              <span class="event-detail__hit" data-hit={impact.hitLevel}>
                {HIT_LEVEL_META[impact.hitLevel] ?? impact.hitLevel}
              </span>
            )}
          </h4>
          {followPending ? (
            <div class="event-detail__empty">
              {bridgeT("market.detail.events.postPending")}
            </div>
          ) : followEmpty ? (
            <div class="event-detail__empty">{bridgeT("market.detail.events.noHit")}</div>
          ) : followRows.length ? (
            <table class="event-detail__table">
              <thead>
                <tr>
                  <th>{bridgeT("market.detail.events.thSymbol")}</th>
                  <th class="event-detail__col-num">T+1</th>
                  <th class="event-detail__col-num">T+3</th>
                  <th class="event-detail__col-num">T+5</th>
                </tr>
              </thead>
              <tbody>
                {followRows.map((r) => (
                  <tr key={r.symbol}>
                    <td>
                      {r.symbol} {r.name}
                    </td>
                    {(["t1", "t3", "t5"] as const).map((f) => (
                      <td
                        key={f}
                        class="event-detail__col-num"
                        data-change={changeTone(r[f])}
                      >
                        {changeText(r[f])}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr class="event-detail__avg-row">
                  <td>{bridgeT("market.detail.events.avg")}</td>
                  {(["t1", "t3", "t5"] as const).map((f) => {
                    const avg = avgOf(f);
                    return (
                      <td
                        key={f}
                        class="event-detail__col-num"
                        data-change={changeTone(avg)}
                      >
                        {changeText(avg)}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          ) : (
            <div class="event-detail__empty">{bridgeT("market.detail.events.noBucket")}</div>
          )}
          <div class="event-detail__follow-note">
            {impact.followFilledAt
              ? bridgeT("market.ui.events.filledAt", { d: fmtDateTime(impact.followFilledAt) })
              : bridgeT("market.ui.events.notFilled")}
            <span class="event-detail__follow-disclaimer">
              {bridgeT("market.detail.events.followNote")}
            </span>
          </div>
        </section>

        {/* E 关联原文 */}
        <section class="event-detail__section">
          <h4 class="event-detail__section-title">{bridgeT("market.detail.events.verdictSource")}</h4>
          {news.length ? (
            <div class="event-detail__news">
              {news.map((n) => (
                <div key={n.id} class="event-detail__news-item">
                  <div class="event-detail__news-head">
                    <span class="event-detail__news-source">{n.source}</span>
                    {n.publishedAt && (
                      <span class="event-detail__news-time">
                        {fmtDateTime(n.publishedAt)}
                      </span>
                    )}
                    {n.multiSourceConfirmed && (
                      <span class="event-detail__news-multi">{bridgeT("market.detail.events.multiNews")}</span>
                    )}
                  </div>
                  {n.url ? (
                    <a
                      class="event-detail__news-title"
                      href={n.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {n.title}
                    </a>
                  ) : (
                    <span class="event-detail__news-title">{n.title}</span>
                  )}
                  {n.summary && (
                    <div class="event-detail__news-summary">{n.summary}</div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div class="event-detail__empty">
              {bridgeT("market.detail.events.noNews")}
            </div>
          )}
        </section>

        {/* F 元信息 · 溯源 */}
        <footer class="event-detail__meta">
          <span class="event-detail__meta-item">
            {bridgeT("market.detail.events.runLabel")}
            {impact.sourceRunId ? (
              <Button type="link" size="small" onClick={this.goRun}>
                {bridgeT("market.detail.events.viewRun")}
              </Button>
            ) : (
              <span class="event-detail__meta-muted">{bridgeT("market.detail.events.noRun")}</span>
            )}
          </span>
          <span class="event-detail__meta-item">
            {bridgeT("market.detail.events.promptLabel")}
            <span class="event-detail__meta-muted">
              {impact.promptVersion || "—"}
            </span>
          </span>
          <span class="event-detail__meta-item">
            {bridgeT("market.detail.events.verdictIdLabel")}
            <span class="event-detail__meta-muted">#{impact.id}</span>
          </span>
        </footer>
      </div>
    );
  },
});
