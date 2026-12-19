/**
 * BatchRematchReviewModal - 批量重匹配「逐条确认」弹窗（2026-12-12）
 *
 * 替代原「一键跑批进度条」：把选中的 shareIds 变成可翻页的队列，
 * 每条独立 识别片名 → 搜索候选 → 勾选主匹配 → 应用/跳过，人工可控，
 * 规避批量一键覆盖导致的错配（参见 12-11 短剧合集错绑事故）。
 *
 * 后端零改动：逐条复用 adminWorkTmdbIdentify / adminTmdbSearchAll / adminMetaRebind。
 * 复用统一候选卡片 MetaResultCard + RematchResultGrid 同款分页（每页 6）。
 * 设计：.docs/12-12/重匹配弹窗样式统一与批量逐个确认方案.md
 */
import { computed, defineComponent, onMounted, ref, type PropType } from "vue";
import { Button, Input, message, Tag } from "@pkg/ui";
import { bridgeT } from "@pkg/utils";
import {
  adminMetaRebind,
  adminTmdbSearchAll,
  adminWorkTmdbIdentify,
  type MetaSearchAllResult,
  type SearchableMetaSource,
  type TmdbSearchItem,
  type WorkTmdbIdentifyResult,
} from "@/api/share";
import { META_SOURCE_OPTIONS, SHARE_MODAL_WIDTH } from "@/constants/share";
import { metaResultKeyOf } from "@/components/MetaResultCard";
import RematchResultGrid from "@/components/WorkTmdbRematchModal/components/RematchResultGrid";
import "./index.scss";

/** 单条队列项状态 */
type EntryStatus = "pending" | "applied" | "skipped" | "failed";
interface BatchEntry {
  shareId: string;
  status: EntryStatus;
  title: string;
  /** 该条独立工作区：切换条目时保留未应用的中间态 */
  query: string;
  identified: WorkTmdbIdentifyResult | null;
  allResult: MetaSearchAllResult | null;
  activeSource: SearchableMetaSource;
  selected: TmdbSearchItem[];
  loading: boolean;
}

const makeEntry = (shareId: string): BatchEntry => ({
  shareId,
  status: "pending",
  title: "",
  query: "",
  identified: null,
  allResult: null,
  activeSource: "tmdb",
  selected: [],
  loading: false,
});

/** 基础更新字段（仅影片信息，不改作品归组/匹配记录，不含危险项）——与 WorkTmdbRematchModal BASIC 对齐 */
const BASIC_ITEM_MASK = [
  "originalTitle",
  "year",
  "releaseDate",
  "posterPath",
  "overview",
  "voteAverage",
  "genres",
];
const BASIC_SHARE_MASK = ["tmdbMeta"];

export default defineComponent({
  name: "BatchRematchReviewModal",
  props: {
    shareIds: {
      type: Array as PropType<string[]>,
      required: true,
    },
    onClose: { type: Function as PropType<() => void>, default: undefined },
    onFinished: { type: Function as PropType<() => void>, default: undefined },
  },
  setup(props) {
    // ---- 条目状态 / 游标 / 完成度派生 ----
    const entries = ref<BatchEntry[]>(props.shareIds.map(makeEntry));
    const cursor = ref(0);
    const submitting = ref(false);
    const current = computed(() => entries.value[cursor.value] ?? null);
    const processedCount = computed(
      () =>
        entries.value.filter((e) => e.status !== "pending").length,
    );
    const allDone = computed(
      () => processedCount.value >= entries.value.length,
    );

    const hasResultOf = (entry: BatchEntry, source: SearchableMetaSource) =>
      Boolean(entry.allResult?.sources[source]?.results.length);

    // ---- 识别 / 搜索：进入条目时按需跑一次，结果写入 entry ----
    /** 识别 + 搜索一条（打开/切到该条时若未初始化则跑一次） */
    const ensureLoaded = async (entry: BatchEntry) => {
      if (entry.identified || entry.loading) return;
      entry.loading = true;
      try {
        const res = await adminWorkTmdbIdentify({ shareId: entry.shareId });
        const data = res?.getData();
        if (data) {
          entry.identified = data;
          entry.title = data.title || data.identification?.query || entry.shareId.slice(0, 8);
          entry.query = data.identification?.query || entry.title;
          if (data.identification?.source === "fallback") {
            message.warning(
              bridgeT(
                "shareAdmin.rematch.msgIdentifyFallback",
                "AI 识别不可用，已按标题清洗，请人工修正搜索词",
              ),
            );
          }
          await doSearch(entry);
        }
      } finally {
        entry.loading = false;
      }
    };

    const doSearch = async (entry: BatchEntry) => {
      if (!entry.query.trim()) {
        message.warning(bridgeT("shareAdmin.rematch.msgInputQuery", "请输入搜索词"));
        return;
      }
      entry.allResult = null;
      entry.selected = [];
      entry.loading = true;
      try {
        const res = await adminTmdbSearchAll({ query: entry.query.trim() });
        const data = res?.getData();
        if (data) {
          entry.allResult = data;
          const firstHit = META_SOURCE_OPTIONS.find((opt) => hasResultOf(entry, opt.value));
          entry.activeSource = firstHit?.value ?? "tmdb";
        }
      } finally {
        entry.loading = false;
      }
    };

    // ---- 勾选 / 导航 / 跳过：单条进度操作 ----
    const handleSearch = () => {
      const entry = current.value;
      if (entry) void doSearch(entry);
    };

    const toggleResult = (item: TmdbSearchItem) => {
      const entry = current.value;
      if (!entry || entry.status === "applied") return;
      const key = metaResultKeyOf(item);
      const idx = entry.selected.findIndex((s) => metaResultKeyOf(s) === key);
      if (idx > -1) entry.selected.splice(idx, 1);
      else entry.selected.push(item);
    };

    const goTo = (index: number) => {
      if (index < 0 || index >= entries.value.length) return;
      cursor.value = index;
      void ensureLoaded(entries.value[index]);
    };

    const skipCurrent = () => {
      const entry = current.value;
      if (!entry || entry.status !== "pending") return;
      entry.status = "skipped";
      advance();
    };

    // ---- 应用 / 前进 / 主按钮：写回并推进游标 ----
    /** 应用当前条 → 下一条（已有跳过记录则不覆盖） */
    const applyAndNext = async () => {
      const entry = current.value;
      if (!entry || entry.status !== "pending") return;
      if (!entry.selected.length) {
        message.warning(bridgeT("shareAdmin.rematch.msgSelectResult", "请至少勾选一个匹配结果"));
        return;
      }
      submitting.value = true;
      try {
        const res = await adminMetaRebind({
          shareIds: [entry.shareId],
          items: entry.selected.map((item) => ({
            source: item.source as SearchableMetaSource,
            externalId: item.externalId,
            mediaType: item.mediaType,
          })),
          fieldMask: {
            item: BASIC_ITEM_MASK,
            edge: [],
            share: BASIC_SHARE_MASK,
          },
          searchQuery: entry.query.trim(),
        });
        if (res?.isSuccess()) {
          entry.status = "applied";
          props.onFinished?.();
          advance();
          if (allDone.value) {
            message.success(
              bridgeT(
                "shareAdmin.batchReview.allDone",
                "全部处理完成：已应用 {applied} 条，跳过 {skipped} 条",
                {
                  applied: entries.value.filter((e) => e.status === "applied").length,
                  skipped: entries.value.filter((e) => e.status === "skipped").length,
                },
              ),
            );
          }
        } else {
          entry.status = "failed";
        }
      } finally {
        submitting.value = false;
      }
    };

    /** 前进到下一个 pending；若当前游标之后没有，回退到第一个 pending（已跳过的可补做） */
    const advance = () => {
      const next = entries.value.findIndex(
        (e, i) => i > cursor.value && e.status === "pending",
      );
      if (next > -1) goTo(next);
    };

    /** 主按钮：全部处理完时关闭弹窗，否则应用当前条 */
    const handlePrimary = () => {
      if (allDone.value) {
        props.onFinished?.();
        close();
        return;
      }
      void applyAndNext();
    };

    const close = () => props.onClose?.();

    // ---- 生命周期 / 渲染辅助 ----
    onMounted(() => {
      if (current.value) void ensureLoaded(current.value);
    });

    const statusLabel = (status: EntryStatus) =>
      status === "applied"
        ? bridgeT("shareAdmin.batchReview.applied", "已应用")
        : status === "skipped"
          ? bridgeT("shareAdmin.batchReview.skipped", "已跳过")
          : status === "failed"
            ? bridgeT("shareAdmin.batchReview.failed", "失败")
            : "";

    return () => {
      const entry = current.value;
      return (
        <div class="batch-rematch-review">
          {/* 队列进度条 */}
          <div class="batch-rematch-review__progress">
            <span class="batch-rematch-review__progress-text">
              {bridgeT("shareAdmin.batchReview.progress", "第 {cur} / {total} 条", {
                cur: cursor.value + 1,
                total: entries.value.length,
              })}
            </span>
            <div
              class="batch-rematch-review__dots"
              role="progressbar"
              aria-valuenow={processedCount.value}
              aria-valuemax={entries.value.length}
            >
              {entries.value.map((e, i) => (
                <button
                  key={e.shareId}
                  type="button"
                  class={{
                    "batch-rematch-review__dot": true,
                    "batch-rematch-review__dot--applied": e.status === "applied",
                    "batch-rematch-review__dot--skipped": e.status === "skipped",
                    "batch-rematch-review__dot--failed": e.status === "failed",
                    "batch-rematch-review__dot--current": i === cursor.value,
                  }}
                  aria-label={`${i + 1} ${statusLabel(e.status)}`}
                  title={`${i + 1} ${statusLabel(e.status)}`}
                  onClick={() => goTo(i)}
                />
              ))}
            </div>
          </div>

          {entry && (
            <div class="batch-rematch-review__body">
              {/* 当前作品标题 */}
              <div class="batch-rematch-review__work">
                <span class="batch-rematch-review__index">{cursor.value + 1}</span>
                <span class="batch-rematch-review__title" title={entry.title || entry.shareId}>
                  {entry.title || entry.shareId.slice(0, 8)}
                </span>
                {entry.status !== "pending" && (
                  <Tag
                    color={
                      entry.status === "applied"
                        ? "success"
                        : entry.status === "failed"
                          ? "error"
                          : undefined
                    }
                  >
                    {statusLabel(entry.status)}
                  </Tag>
                )}
              </div>

              {/* 识别/搜索区 */}
              <section class="batch-rematch-review__step">
                <div class="batch-rematch-review__step-head">
                  <span class="batch-rematch-review__step-index">1</span>
                  <span>{bridgeT("shareAdmin.rematch.stepFind", "找到作品")}</span>
                </div>
                <div class="batch-rematch-review__search">
                  <Input
                    value={entry.query}
                    onUpdate:value={(val: string) => (entry.query = val)}
                    placeholder={bridgeT("shareAdmin.rematch.queryPlaceholder", "搜索词（可人工修正）")}
                    onPressEnter={handleSearch}
                    disabled={entry.status === "applied"}
                  />
                  <Button size="small" type="primary" loading={entry.loading} onClick={handleSearch}>
                    {bridgeT("shareAdmin.rematch.search", "搜索")}
                  </Button>
                </div>
                {entry.identified?.identification && (
                  <div class="batch-rematch-review__ai">
                    <Tag
                      color={
                        entry.identified.identification.source === "llm" ? "success" : "warning"
                      }
                    >
                      {entry.identified.identification.source === "llm"
                        ? bridgeT("shareAdmin.rematch.llmSource", "AI 识别")
                        : bridgeT("shareAdmin.rematch.fallbackSource", "本地降级")}
                    </Tag>
                    <span class="batch-rematch-review__ai-summary">
                      {entry.identified.identification.query} ·{" "}
                      {Number(entry.identified.identification.confidence).toFixed(2)}
                    </span>
                  </div>
                )}
              </section>

              {/* 候选结果区（统一网格 + 分页） */}
              <section class="batch-rematch-review__step">
                <div class="batch-rematch-review__step-head">
                  <span class="batch-rematch-review__step-index">2</span>
                  <span>
                    {bridgeT("shareAdmin.rematch.stepPick", "选择匹配结果（首个为主匹配）")}
                  </span>
                </div>
                {entry.allResult && (
                  <div class="batch-rematch-review__sources">
                    {META_SOURCE_OPTIONS.map((opt) => (
                      <Tag
                        key={opt.value}
                        class={{
                          "batch-rematch-review__source-tag": true,
                          "batch-rematch-review__source-tag--active": entry.activeSource === opt.value,
                          "batch-rematch-review__source-tag--empty": !hasResultOf(entry, opt.value),
                        }}
                        onClick={() => (entry.activeSource = opt.value)}
                      >
                        {opt.label}
                        {hasResultOf(entry, opt.value)
                          ? `（${entry.allResult?.sources[opt.value]?.results.length ?? 0}）`
                          : ""}
                      </Tag>
                    ))}
                  </div>
                )}
                {(entry.loading || entry.allResult !== null) && (
                  <RematchResultGrid
                    results={entry.allResult?.sources[entry.activeSource]?.results ?? []}
                    selected={entry.selected}
                    loading={entry.loading}
                    error={entry.allResult?.sources[entry.activeSource]?.error ?? null}
                    onToggle={toggleResult}
                  />
                )}
              </section>
            </div>
          )}

          {/* 底部操作：sticky 常驻 */}
          <div class="batch-rematch-review__footer">
            <span class="batch-rematch-review__hint">
              {entry?.selected.length
                ? bridgeT("shareAdmin.rematch.selectedCount", "已选 {n} 项", {
                    n: entry.selected.length,
                  })
                : bridgeT("shareAdmin.rematch.hintSelectResult", "选择结果后可应用匹配")}
            </span>
            <div class="batch-rematch-review__actions">
              <Button onClick={close}>
                {bridgeT("common.cancel", "取消")}
              </Button>
              <Button
                disabled={cursor.value === 0}
                onClick={() => goTo(cursor.value - 1)}
              >
                {bridgeT("shareAdmin.batchReview.prev", "上一条")}
              </Button>
              <Button
                disabled={!current.value || current.value.status !== "pending"}
                onClick={skipCurrent}
              >
                {bridgeT("shareAdmin.batchReview.skip", "跳过")}
              </Button>
              <Button
                type="primary"
                loading={submitting.value}
                disabled={!allDone.value && (!current.value || current.value.status !== "pending")}
                onClick={handlePrimary}
              >
                {allDone.value
                  ? bridgeT("shareAdmin.batchReview.close", "完成并关闭")
                  : bridgeT("shareAdmin.batchReview.applyNext", "应用并下一条")}
              </Button>
            </div>
          </div>
        </div>
      );
    };
  },
});
