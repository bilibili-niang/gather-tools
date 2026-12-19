/**
 * WorkTmdbRematchModal - 作品卡右键「重新匹配 TMDB」弹窗（2026-12-07 交互重构）
 *
 * 三步动线：找到作品 → 选择 TMDB 结果 → 确认更新内容。
 * 信息架构原则：默认只露出用户能理解的 3 个更新预设；
 * 内部字段（归并键/外部 ID/绑定状态/证据路径）与危险操作折叠到高级区，避免误操作。
 *
 * 2026-12-09 布局与搜索交互改版（.docs/12-09/重匹配弹窗布局与搜索交互改版方案.md）：
 * 收敛为弹窗唯一滚动区（footer 粘底）；结果改紧凑网格（少平铺/多折叠，见 RematchResultGrid）；
 * 触发搜索即清空旧结果与旧勾选。
 *
 * 设计纪律：LLM 只产 query，最终 TMDB ID 必须来自真实搜索结果；
 * manualMatch / 覆盖资源原标题 / purgeForeignWorks 默认关闭，需显式勾选。
 *
 * 方案：.docs/12-07/重匹配弹窗交互重构方案.md
 */
import { computed, defineComponent, nextTick, onMounted, ref, watch, type PropType } from "vue";
import { Button, Checkbox, Input, message, Radio, Spin, Tag } from "@pkg/ui";
import { bridgeT } from "@pkg/utils";
import { FileTree } from "@pkg/core";
import {
  adminGetShareDetail,
  adminMetaRebind,
  adminTmdbSearchAll,
  adminWorkTmdbIdentify,
  type MetaSearchAllResult,
  type RebindEdgePatch,
  type SearchableMetaSource,
  type ShareItem,
  type ShareItemCard,
  type TmdbSearchItem,
  type WorkTmdbIdentifyResult,
} from "@/api/share";
import { META_SOURCE_OPTIONS } from "@/constants/share";
import { metaResultKeyOf } from "@/components/TmdbManualMatchModal/components/MetaResultList";
import CurrentMatchPanel from "@/components/TmdbManualMatchModal/components/CurrentMatchPanel";
import RematchResultGrid from "./components/RematchResultGrid";
import "./index.scss";

// labelKey 为唯一稳定键（两个字段都叫 title，不能只靠 key）；中文仅作兜底
type FieldDef = { key: string; labelKey: string; label: string; default: boolean };
type Preset = "basic" | "full" | "custom";
type PresetValue = Exclude<Preset, "custom">;

const ITEM_FIELDS: FieldDef[] = [
  { key: "title", labelKey: "shareAdmin.rematch.field.title", label: "作品标题（重算归并键）", default: false },
  { key: "kind", labelKey: "shareAdmin.rematch.field.kind", label: "作品类型（重算归并键）", default: false },
  { key: "seasonNumber", labelKey: "shareAdmin.rematch.field.seasonNumber", label: "季号（重算归并键）", default: false },
  { key: "externalSource", labelKey: "shareAdmin.rematch.field.externalSource", label: "外部来源（重算归并键）", default: false },
  { key: "externalId", labelKey: "shareAdmin.rematch.field.externalId", label: "外部 ID（重算归并键）", default: false },
  { key: "originalTitle", labelKey: "shareAdmin.rematch.field.originalTitle", label: "原名", default: true },
  { key: "year", labelKey: "shareAdmin.rematch.field.year", label: "年份", default: true },
  { key: "releaseDate", labelKey: "shareAdmin.rematch.field.releaseDate", label: "发行日期", default: true },
  { key: "posterPath", labelKey: "shareAdmin.rematch.field.posterPath", label: "海报", default: true },
  { key: "overview", labelKey: "shareAdmin.rematch.field.overview", label: "简介", default: true },
  { key: "voteAverage", labelKey: "shareAdmin.rematch.field.voteAverage", label: "评分", default: true },
  { key: "genres", labelKey: "shareAdmin.rematch.field.genres", label: "类型标签", default: true },
  { key: "matchStatus", labelKey: "shareAdmin.rematch.field.matchStatus", label: "匹配状态（高级）", default: false },
  { key: "matchConfidence", labelKey: "shareAdmin.rematch.field.matchConfidence", label: "匹配置信度（高级）", default: false },
];

const EDGE_FIELDS: FieldDef[] = [
  { key: "evidence", labelKey: "shareAdmin.rematch.field.evidence", label: "文件树证据路径（整组替换）", default: true },
  { key: "contentConfidence", labelKey: "shareAdmin.rematch.field.contentConfidence", label: "绑定置信度", default: true },
  { key: "status", labelKey: "shareAdmin.rematch.field.status", label: "绑定状态", default: false },
];

const SHARE_FIELDS: FieldDef[] = [
  { key: "tmdbMeta", labelKey: "shareAdmin.rematch.field.tmdbMeta", label: "TMDB 元数据（主绑定）", default: true },
  { key: "manualMatch", labelKey: "shareAdmin.rematch.field.manualMatch", label: "标记为手动匹配（后续自动富化将跳过）", default: false },
  { key: "title", labelKey: "shareAdmin.rematch.field.shareTitle", label: "用 TMDB 标题覆盖资源原标题", default: false },
];

const ALL_FIELDS = [...ITEM_FIELDS, ...EDGE_FIELDS, ...SHARE_FIELDS];
const FIELD_BY_LABEL = new Map(ALL_FIELDS.map((f) => [f.labelKey, f]));
const fieldId = (f: FieldDef) => `${f.labelKey}:${f.key}`;
const labelId = (labelKey: string) => {
  const f = FIELD_BY_LABEL.get(labelKey);
  return f ? fieldId(f) : "";
};

// 推荐预设：只改「看到的信息」，不改作品归属，不碰绑定/匹配记录
const BASIC_LABELS = [
  "shareAdmin.rematch.field.tmdbMeta",
  "shareAdmin.rematch.field.originalTitle",
  "shareAdmin.rematch.field.year",
  "shareAdmin.rematch.field.releaseDate",
  "shareAdmin.rematch.field.posterPath",
  "shareAdmin.rematch.field.overview",
  "shareAdmin.rematch.field.voteAverage",
  "shareAdmin.rematch.field.genres",
];
// 完整预设：加上作品归属（会重算归并键）与匹配记录，仍不含危险操作
const FULL_LABELS = [
  ...BASIC_LABELS,
  "shareAdmin.rematch.field.title",
  "shareAdmin.rematch.field.kind",
  "shareAdmin.rematch.field.seasonNumber",
  "shareAdmin.rematch.field.externalSource",
  "shareAdmin.rematch.field.externalId",
  "shareAdmin.rematch.field.matchStatus",
  "shareAdmin.rematch.field.matchConfidence",
  "shareAdmin.rematch.field.evidence",
  "shareAdmin.rematch.field.contentConfidence",
  "shareAdmin.rematch.field.status",
];

const DISPLAY_LABELS = BASIC_LABELS;
const IDENTITY_LABELS = [
  "shareAdmin.rematch.field.title",
  "shareAdmin.rematch.field.kind",
  "shareAdmin.rematch.field.seasonNumber",
  "shareAdmin.rematch.field.externalSource",
  "shareAdmin.rematch.field.externalId",
];
const RECORD_LABELS = [
  "shareAdmin.rematch.field.matchStatus",
  "shareAdmin.rematch.field.matchConfidence",
  "shareAdmin.rematch.field.evidence",
  "shareAdmin.rematch.field.contentConfidence",
  "shareAdmin.rematch.field.status",
];

export default defineComponent({
  name: "WorkTmdbRematchModal",
  props: {
    work: { type: Object as PropType<ShareItemCard>, required: true },
    onSuccess: { type: Function as PropType<() => void>, default: undefined },
    /** 重绑后主条目 id 变化：详情页据此 replace URL，避免停留在失效的 t: 键 */
    onKeyChange: { type: Function as PropType<(newKey: string) => void>, default: undefined },
    onClose: { type: Function as PropType<() => void>, default: undefined },
  },
  setup(props) {
    // ---- 表单状态：识别/搜索/提交标志 + 结果与勾选 + 范围/预设/展开开关 ----
    const identifying = ref(false);
    const searching = ref(false);
    const submitting = ref(false);
    const identified = ref<WorkTmdbIdentifyResult | null>(null);
    const query = ref("");
    const allResult = ref<MetaSearchAllResult | null>(null);
    const activeSource = ref<SearchableMetaSource>("tmdb");
    const selectedResults = ref<TmdbSearchItem[]>([]);
    const checked = ref<Record<string, boolean>>({});
    const selectedEdgeIds = ref<string[]>([]);
    const selectedShareIds = ref<string[]>([]);
    const scopeMode = ref<"representative" | "all" | "selected">("representative");
    const purgeForeignWorks = ref(false);
    const presetMode = ref<Preset>("basic");
    const showCustom = ref(false);
    const showAdvanced = ref(false);
    const showEvidence = ref(false);

    // ---- 当前匹配 + 文件树（对齐手动匹配弹窗）：打开拉管理端详情，边操作原地刷新 ----
    const detail = ref<ShareItem | null>(null);
    const detailLoading = ref(false);
    const detailError = ref(false);
    const loadDetail = async () => {
      detailLoading.value = true;
      detailError.value = false;
      try {
        const res = await adminGetShareDetail(props.work.shareId);
        if (res?.isSuccess()) {
          detail.value = res.getData();
        } else {
          detailError.value = true;
        }
      } catch {
        detailError.value = true;
      } finally {
        detailLoading.value = false;
      }
    };
    onMounted(() => {
      void loadDetail();
    });

    const treeRef = ref<any>(null);
    const treeData = computed(() => detail.value?.fileTree?.tree ?? null);
    const treeTruncated = computed(() => detail.value?.fileTree?.truncated === true);
    watch(treeData, async () => {
      await nextTick();
      treeRef.value?.collapseAll?.();
    });

    // 默认搜索词用作品卡标题；AI 识别是可选辅助，不跑也能搜。
    query.value = props.work.title || "";
    // 作品卡 id 是代表条目 id（share_item.id），写回资源要用代表资源 share.id
    selectedShareIds.value = [props.work.shareId];

    // ---- 字段预设：默认值初始化 + 预设切换（basic/full/custom） ----
    const applyPresetValues = (preset: PresetValue) => {
      const active = preset === "basic" ? BASIC_LABELS : FULL_LABELS;
      for (const f of ALL_FIELDS) checked.value[fieldId(f)] = false;
      for (const label of active) {
        const id = labelId(label);
        if (id) checked.value[id] = true;
      }
    };
    applyPresetValues("basic");

    const selectPreset = (preset: Preset) => {
      presetMode.value = preset;
      showCustom.value = preset === "custom";
      if (preset !== "custom") applyPresetValues(preset);
    };

    const hasResultOf = (source: SearchableMetaSource) =>
      Boolean(allResult.value?.sources[source]?.results.length);

    const primaryResult = computed(() => selectedResults.value[0] ?? null);
    const identification = computed(() => identified.value?.identification ?? null);

    // ---- 识别 / 搜索：AI 识别可选，搜索词默认取卡面标题 ----
    const runIdentify = async () => {
      identifying.value = true;
      try {
        // groupKey 与 shareId 双传：作品组解析失败时用卡面代表资源兜底，避免识别接口整体失败。
        const res = await adminWorkTmdbIdentify({
          groupKey: props.work.groupKey || undefined,
          shareId: props.work.shareId,
        });
        const data = res?.getData();
        if (!data) return;
        identified.value = data;
        query.value = data.identification?.query || props.work.title || "";
        selectedEdgeIds.value = data.edges.map((e) => e.id);
        selectedShareIds.value = [...data.shareIds];
        if (data.identification?.source === "fallback") {
          message.warning(bridgeT("shareAdmin.rematch.msgIdentifyFallback", "AI 识别不可用，已按标题清洗，请人工修正搜索词"));
        }
        void handleSearch();
      } finally {
        identifying.value = false;
      }
    };

    const handleSearch = async () => {
      if (!query.value.trim()) {
        message.warning(bridgeT("shareAdmin.rematch.msgInputQuery", "请输入搜索词"));
        return;
      }
      // 触发搜索即清空旧结果与旧勾选（2026-12-09）：新搜索 = 新上下文，
      // 避免 loading 期间旧结果残留、过期勾选被误应用。
      allResult.value = null;
      selectedResults.value = [];
      searching.value = true;
      try {
        const res = await adminTmdbSearchAll({ query: query.value.trim() });
        const data = res?.getData();
        if (data) {
          allResult.value = data;
          const firstHit = META_SOURCE_OPTIONS.find((opt) => hasResultOf(opt.value));
          activeSource.value = firstHit?.value ?? "tmdb";
        }
      } finally {
        searching.value = false;
      }
    };

    // ---- 勾选：结果项 / 绑定边 / 网盘资源 ----
    const handleToggle = (item: TmdbSearchItem) => {
      const key = metaResultKeyOf(item);
      const index = selectedResults.value.findIndex((s) => metaResultKeyOf(s) === key);
      if (index > -1) selectedResults.value.splice(index, 1);
      else selectedResults.value.push(item);
    };

    const toggleEdge = (edgeId: string) => {
      const i = selectedEdgeIds.value.indexOf(edgeId);
      if (i > -1) selectedEdgeIds.value.splice(i, 1);
      else selectedEdgeIds.value.push(edgeId);
    };

    const maskOf = (fields: FieldDef[]) =>
      fields.filter((f) => checked.value[fieldId(f)]).map((f) => f.key);

    // 卡面 shareId 是代表资源 share.id（32 位十六进制），与条目 id 不同源；
    // 识别失败时用它兜底，保证「手动输入 query → 搜索 → 勾选 TMDB → 应用」最短路径可用。
    const effectiveShareId = computed(
      () => identified.value?.shareId || props.work.shareId,
    );
    const effectiveShareIds = computed(
      () => identified.value?.shareIds?.length ? identified.value.shareIds : [props.work.shareId],
    );

    const targetShareIds = computed(() => {
      if (scopeMode.value === "all") return effectiveShareIds.value;
      if (scopeMode.value === "selected") {
        return effectiveShareIds.value.filter((id) => selectedShareIds.value.includes(id));
      }
      return [effectiveShareId.value];
    });

    const toggleShare = (shareId: string) => {
      const i = selectedShareIds.value.indexOf(shareId);
      if (i > -1) selectedShareIds.value.splice(i, 1);
      else selectedShareIds.value.push(shareId);
    };

    // ---- 提交：组装 fieldMask/edgePatches 写回，成功后更新主条目地址并关闭 ----
    const submit = async () => {
      // AI 识别只是辅助手段，不再是应用匹配的硬前置。
      if (!selectedResults.value.length) {
        message.warning(bridgeT("shareAdmin.rematch.msgSelectResult", "请至少勾选一个匹配结果"));
        return;
      }
      if (!targetShareIds.value.length) {
        message.warning(bridgeT("shareAdmin.rematch.msgSelectResource", "请至少选择一个网盘资源"));
        return;
      }
      submitting.value = true;
      try {
        // 未跑 AI 识别时没有绑定边信息：不下发 edge mask，避免提交一个无法应用的勾选。
        const data = identified.value;
        const edgeMask = data?.edges?.length ? maskOf(EDGE_FIELDS) : [];
        const edgePatches: RebindEdgePatch[] = edgeMask.length
          ? (data?.edges ?? [])
              .filter(
                (edge) =>
                  selectedEdgeIds.value.includes(edge.id) &&
                  targetShareIds.value.includes(edge.shareId),
              )
              .map((edge) => ({
                edgeId: edge.id,
                shareId: edge.shareId,
                evidence: { paths: data?.identification?.evidence ?? [] },
                contentConfidence: data?.identification?.confidence ?? null,
              }))
          : [];
        const shareMask = maskOf(SHARE_FIELDS);
        const res = await adminMetaRebind({
          shareIds: targetShareIds.value,
          items: selectedResults.value.map((item) => ({
            source: item.source as SearchableMetaSource,
            externalId: item.externalId,
            mediaType: item.mediaType,
          })),
          fieldMask: {
            item: maskOf(ITEM_FIELDS),
            edge: edgeMask,
            share: shareMask,
          },
          edgePatches,
          purgeForeignWorks: purgeForeignWorks.value,
          // 危险项必须与 fieldMask.share 同步透传，否则后端 rebindWithMask 收到勾选也不写。
          manualMatch: shareMask.includes("manualMatch"),
          overwriteShareTitle: shareMask.includes("title"),
          searchQuery: query.value.trim(),
        });
        if (res?.isSuccess()) {
          // 主绑定从 t: 标题键迁到 e: 外部 ID 键后，旧 URL 会失效；
          // 用后端返回的主条目 id（32hex，后端四轨解析支持）替换当前地址。
          const primaryId = res?.getData?.()?.primaryItemIds?.[0];
          if (primaryId) props.onKeyChange?.(String(primaryId));
          props.onSuccess?.();
          props.onClose?.();
        }
      } finally {
        submitting.value = false;
      }
    };

    // ---- 渲染辅助：字段勾选框 / 字段组 / 危险项 ----
    const fieldsByLabels = (labels: string[]) =>
      labels.map((label) => FIELD_BY_LABEL.get(label)).filter((f): f is FieldDef => Boolean(f));

    const renderField = (f: FieldDef) => (
      <Checkbox
        key={fieldId(f)}
        class="work-rematch__field"
        checked={checked.value[fieldId(f)]}
        onChange={(e: { target: { checked: boolean } }) => {
          checked.value[fieldId(f)] = e.target.checked;
          presetMode.value = "custom";
          showCustom.value = true;
        }}
      >
        {bridgeT(f.labelKey, f.label)}
      </Checkbox>
    );

    const renderFieldGroup = (title: string, labels: string[]) => (
      <div class="work-rematch__field-group">
        <div class="work-rematch__group-title">{title}</div>
        <div class="work-rematch__fields">{fieldsByLabels(labels).map(renderField)}</div>
      </div>
    );

    const renderDangerCheckbox = (labelKey: string) => {
      const f = FIELD_BY_LABEL.get(labelKey);
      if (!f) return null;
      return (
        <Checkbox
          key={fieldId(f)}
          class="work-rematch__field"
          checked={checked.value[fieldId(f)]}
          onChange={(e: { target: { checked: boolean } }) => {
            checked.value[fieldId(f)] = e.target.checked;
          }}
        >
          {bridgeT(f.labelKey, f.label)}
        </Checkbox>
      );
    };

    return () => (
      <div class="work-rematch">
        <div class="work-rematch__head">
          <div class="work-rematch__work-title" title={props.work.title}>
            {props.work.title}
          </div>
        </div>

        <div class="work-rematch__body">
          <div class="work-rematch__main">
            {/* 当前匹配：对齐手动匹配，展示资源已挂载作品边，可解除/设主/移除 */}
            <CurrentMatchPanel
              shareId={effectiveShareId.value}
              detail={detail.value}
              detailLoading={detailLoading.value}
              detailError={detailError.value}
              onChanged={() => {
                void loadDetail();
                props.onSuccess?.();
              }}
              onReload={() => void loadDetail()}
            />

            {/* 步骤 1：找到作品。搜索是主操作，AI 识别降级为辅助入口 */}
            <section class="work-rematch__step">
            <div class="work-rematch__step-head">
              <span class="work-rematch__step-index">1</span>
              <span>{bridgeT("shareAdmin.rematch.stepFind", "找到作品")}</span>
            </div>
            <div class="work-rematch__search">
              <Input
                value={query.value}
                onUpdate:value={(val: string) => (query.value = val)}
                placeholder={bridgeT("shareAdmin.rematch.queryPlaceholder", "搜索词（可人工修正）")}
                onPressEnter={handleSearch}
              />
              <Button size="small" type="primary" loading={searching.value} onClick={handleSearch}>
                {bridgeT("shareAdmin.rematch.search", "搜索")}
              </Button>
            </div>
            <div class="work-rematch__ai-row">
              <Button size="small" type="link" loading={identifying.value} onClick={runIdentify}>
                {bridgeT("shareAdmin.rematch.aiLink", "AI 识别片名")}
              </Button>
              {identification.value && (
                <>
                  <Tag color={identification.value.source === "llm" ? "success" : "warning"}>
                    {identification.value.source === "llm"
                      ? bridgeT("shareAdmin.rematch.llmSource", "AI 识别")
                      : bridgeT("shareAdmin.rematch.fallbackSource", "本地降级")}
                  </Tag>
                  <span class="work-rematch__ai-summary">
                    {identification.value.query} · {identification.value.mediaType === "tv" ? "TV" : "Movie"} ·{" "}
                    {Number(identification.value.confidence).toFixed(2)}
                  </span>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => (showEvidence.value = !showEvidence.value)}
                  >
                    {showEvidence.value
                      ? bridgeT("shareAdmin.rematch.hideEvidence", "收起依据")
                      : bridgeT("shareAdmin.rematch.viewEvidence", "查看依据")}
                  </Button>
                </>
              )}
            </div>
            {showEvidence.value && identification.value && (
              <div class="work-rematch__evidence">
                <span>{identification.value.reason}</span>
                {identification.value.evidence.length > 0 && (
                  <span class="work-rematch__paths">
                    {bridgeT("shareAdmin.rematch.evidence", "依据")}：
                    {identification.value.evidence.join(" / ")}
                  </span>
                )}
              </div>
            )}
          </section>

          {/* 步骤 2：选择真实 TMDB 候选，首个为主匹配 */}
          <section class="work-rematch__step">
            <div class="work-rematch__step-head">
              <span class="work-rematch__step-index">2</span>
              <span>{bridgeT("shareAdmin.rematch.stepPick", "选择匹配结果（首个为主匹配）")}</span>
            </div>
            {allResult.value && (
              <div class="work-rematch__sources">
                {META_SOURCE_OPTIONS.map((opt) => (
                  <Tag
                    key={opt.value}
                    class={{
                      "work-rematch__source-tag": true,
                      "work-rematch__source-tag--active": activeSource.value === opt.value,
                      "work-rematch__source-tag--empty": !hasResultOf(opt.value),
                    }}
                    title={
                      allResult.value?.sources[opt.value]?.ok === false
                        ? allResult.value?.sources[opt.value]?.error ?? undefined
                        : undefined
                    }
                    onClick={() => (activeSource.value = opt.value)}
                  >
                    {opt.label}
                    {hasResultOf(opt.value)
                      ? `（${allResult.value?.sources[opt.value]?.results.length ?? 0}）`
                      : ""}
                  </Tag>
                ))}
              </div>
            )}
            {(searching.value || allResult.value !== null) && (
              <RematchResultGrid
                results={allResult.value?.sources[activeSource.value]?.results ?? []}
                selected={selectedResults.value}
                loading={searching.value}
                error={allResult.value?.sources[activeSource.value]?.error ?? null}
                onToggle={handleToggle}
              />
            )}
          </section>

          {/* 步骤 3：更新内容预设；内部字段与危险项默认不露 */}
          <section class="work-rematch__step">
            <div class="work-rematch__step-head">
              <span class="work-rematch__step-index">3</span>
              <span>{bridgeT("shareAdmin.rematch.stepUpdate", "确认更新内容")}</span>
            </div>
            <Radio.Group
              class="work-rematch__presets"
              value={presetMode.value}
              onChange={(e: { target: { value: Preset } }) => selectPreset(e.target.value)}
            >
              <Radio value="basic" class="work-rematch__preset">
                <span class="work-rematch__preset-title">
                  {bridgeT("shareAdmin.rematch.presetBasic", "仅更新影片信息（推荐）")}
                </span>
                <span class="work-rematch__preset-hint">
                  {bridgeT("shareAdmin.rematch.presetBasicHint", "海报、简介、评分等，不改变作品归组")}
                </span>
              </Radio>
              <Radio value="full" class="work-rematch__preset">
                <span class="work-rematch__preset-title">
                  {bridgeT("shareAdmin.rematch.presetFull", "更新全部可识别信息")}
                </span>
                <span class="work-rematch__preset-hint">
                  {bridgeT("shareAdmin.rematch.presetFullHint", "含作品归属与匹配记录，适合纠正错配")}
                </span>
              </Radio>
              <Radio value="custom" class="work-rematch__preset">
                <span class="work-rematch__preset-title">
                  {bridgeT("shareAdmin.rematch.presetCustom", "自定义")}
                </span>
                <span class="work-rematch__preset-hint">
                  {bridgeT("shareAdmin.rematch.presetCustomHint", "按字段勾选，适合特殊场景")}
                </span>
              </Radio>
            </Radio.Group>

            {showCustom.value && (
              <div class="work-rematch__custom">
                {renderFieldGroup(
                  bridgeT("shareAdmin.rematch.fieldGroupDisplay", "展示信息"),
                  DISPLAY_LABELS,
                )}
                {renderFieldGroup(
                  bridgeT("shareAdmin.rematch.fieldGroupIdentity", "作品归属（会重新归组）"),
                  IDENTITY_LABELS,
                )}
                {renderFieldGroup(
                  bridgeT("shareAdmin.rematch.fieldGroupRecord", "匹配记录（高级）"),
                  RECORD_LABELS,
                )}
              </div>
            )}

            <div class="work-rematch__advanced">
              <Button
                size="small"
                type="link"
                onClick={() => (showAdvanced.value = !showAdvanced.value)}
              >
                {showAdvanced.value
                  ? bridgeT("shareAdmin.rematch.hideAdvanced", "收起高级选项")
                  : bridgeT("shareAdmin.rematch.advanced", "高级选项")}
              </Button>
              {showAdvanced.value && (
                <div class="work-rematch__advanced-body">
                  <div class="work-rematch__advanced-hint">
                    {bridgeT("shareAdmin.rematch.advancedHint", "以下操作会改变自动匹配行为或删除绑定，默认关闭")}
                  </div>
                  {renderDangerCheckbox("shareAdmin.rematch.field.manualMatch")}
                  {renderDangerCheckbox("shareAdmin.rematch.field.shareTitle")}
                  <Checkbox
                    class="work-rematch__field"
                    checked={purgeForeignWorks.value}
                    onChange={(e: { target: { checked: boolean } }) => {
                      purgeForeignWorks.value = e.target.checked;
                    }}
                  >
                    {bridgeT("shareAdmin.rematch.purge", "清除未选中的全部绑定边（误配纠正时用）")}
                  </Checkbox>
                </div>
              )}
            </div>

            {effectiveShareIds.value.length > 1 && (
              <div class="work-rematch__scope">
                <span>{bridgeT("shareAdmin.rematch.scope", "作用范围")}：</span>
                <Radio.Group
                  value={scopeMode.value}
                  onChange={(e: { target: { value: "representative" | "all" | "selected" } }) =>
                    (scopeMode.value = e.target.value)
                  }
                >
                  <Radio.Button value="representative">
                    {bridgeT("shareAdmin.rematch.scopeOne", "仅代表资源")}
                  </Radio.Button>
                  <Radio.Button value="all">
                    {bridgeT("shareAdmin.rematch.scopeAll", "全部资源")}
                  </Radio.Button>
                  <Radio.Button value="selected">
                    {bridgeT("shareAdmin.rematch.scopeSelected", "指定资源")}
                  </Radio.Button>
                </Radio.Group>
                <span>
                  {targetShareIds.value.length} / {effectiveShareIds.value.length}{" "}
                  {bridgeT("shareAdmin.rematch.resourceCount", "个网盘资源")}
                </span>
                {scopeMode.value === "selected" && (
                  <div class="work-rematch__scope-list">
                    {effectiveShareIds.value.map((shareId) => (
                      <Checkbox
                        key={shareId}
                        class="work-rematch__field"
                        checked={selectedShareIds.value.includes(shareId)}
                        onChange={() => toggleShare(shareId)}
                      >
                        {shareId.slice(0, 8)}
                      </Checkbox>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
          </div>

          {/* 左栏：资源文件树（匹配依据；与手动匹配弹窗同布局） */}
          <aside class="work-rematch__tree">
            <div class="work-rematch__tree-head">
              <span class="work-rematch__tree-title">
                {bridgeT("shareAdmin.matchModal.fileTree", "资源文件树")}
              </span>
              {treeData.value && (
                <div class="work-rematch__tree-actions">
                  <Button size="small" type="text" onClick={() => treeRef.value?.expandAll?.()}>
                    {bridgeT("shareAdmin.matchModal.expand", "展开")}
                  </Button>
                  <Button size="small" type="text" onClick={() => treeRef.value?.collapseAll?.()}>
                    {bridgeT("shareAdmin.matchModal.collapse", "收起")}
                  </Button>
                </div>
              )}
            </div>
            {detailLoading.value ? (
              <div class="work-rematch__tree-empty">
                <Spin />
              </div>
            ) : treeData.value ? (
              <div class="work-rematch__tree-scroll">
                <FileTree ref={treeRef} node={treeData.value} />
              </div>
            ) : (
              <div class="work-rematch__tree-empty">
                {bridgeT("shareAdmin.matchModal.treeEmpty", "暂无文件树")}
              </div>
            )}
            {treeTruncated.value && (
              <div class="work-rematch__tree-truncated">
                {bridgeT("shareAdmin.matchModal.treeTruncated", "文件树已截断")}
              </div>
            )}
          </aside>
        </div>

        <div class="work-rematch__footer">
          <span class="work-rematch__hint">
            {primaryResult.value
              ? `${bridgeT("shareAdmin.rematch.selectedCount", "已选 {n} 项", {
                  n: selectedResults.value.length,
                })} · ${bridgeT("shareAdmin.rematch.impactSummary", "将更新 {n} 个网盘资源", {
                  n: targetShareIds.value.length,
                })}`
              : bridgeT("shareAdmin.rematch.hintSelectResult", "选择结果后可应用匹配")}
          </span>
          <div class="work-rematch__actions">
            <Button onClick={() => props.onClose?.()}>
              {bridgeT("common.cancel", "取消")}
            </Button>
            <Button type="primary" loading={submitting.value} onClick={submit}>
              {bridgeT("shareAdmin.rematch.apply", "应用匹配")}
            </Button>
          </div>
        </div>
      </div>
    );
  },
});
