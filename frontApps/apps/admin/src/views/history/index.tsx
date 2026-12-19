/**
 * 播放历史页（/history，2026-10-15 建，2026-11-27 交互增强）
 * 时间线分组（今天/昨天/更早，组头可折叠，组内同作品多集聚合、未完成优先）+
 * 独立接口的全局未完成置顶「继续观看」区块 + 条目新标签打开详情（保留本页上下文）；
 * 进度改"还剩 X%"驱动力视角；骨架屏加载态；整卡可点（删除钮阻止冒泡）；单条删除 / 清空。
 * 竞品对标：B 站/YouTube 日期分组、爱奇艺剩余时长文案、腾讯视频未完成区分。
 * 路由 meta 走默认登录守卫（未登录自动弹登录框）。
 * 子组件：LandingHeader
 * 数据源：播放历史、未完成播放记录等接口
 */
import { computed, defineComponent, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";
import { Button, Empty, Spin } from "@pkg/ui";
import type { RouteMeta } from "@/router/routeMeta";
import LandingHeader from "@/components/landing/LandingHeader";
import {
  clearPlayHistory,
  listPlayHistory,
  listUnfinishedPlayHistory,
  removePlayHistory,
  type PlayHistoryRow,
} from "@/api/playHistory";
import { tmdbImageUrl } from "@pkg/utils";
import { formatDate } from "@pkg/core";
import { useConfirmAction } from "@/composables/useConfirmAction";
import { PLATFORM_LABELS, platformText } from "@/constants/share";
import "./index.scss";

/** 秒 → mm:ss / hh:mm:ss */
const fmtTime = (sec: number | null | undefined) => {
  if (!sec || sec <= 0) return "--:--";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
};

/** 北京墙钟日历日差（同一口径供分组与条目时间共用）——按 §8.1 UTC+8 偏移实现，
 *  不依赖浏览器时区（非 +8 用户今天/昨天不偏移） */
const dayDiff = (iso: string) => {
  const toUtcDay = (ymd: string) =>
    Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)));
  return Math.round(
    (toUtcDay(formatDate(new Date(), "YYYY-MM-DD")) - toUtcDay(formatDate(iso, "YYYY-MM-DD"))) / 86400_000
  );
};

type GroupKey = "today" | "yesterday" | "earlier";
interface HistoryGroup {
  key: GroupKey;
  /** earlier 组的具体日期标签（MM-DD），today/yesterday 为空 */
  date: string;
  rows: PlayHistoryRow[];
}

/** 组内聚合单元：同一 shareId 的多集记录（保持原始 updatedAt 倒序） */
export interface HistoryEntry {
  shareId: string;
  rows: PlayHistoryRow[];
  /** 最近观看的一集，代表作品卡主体（海报/标题/进度） */
  latest: PlayHistoryRow;
}

/** 组内同作品聚合成一条作品卡：按首次出现顺序（后端已按 updatedAt 倒序）保持排列。
 *  只在日期分组内聚合，跨天不合并——时间线语义与分页 total/records 均不受影响，
 *  翻页追加后由 computed 重新派生。 */
export const aggregateGroupRows = (rows: PlayHistoryRow[]): HistoryEntry[] => {
  const entries: HistoryEntry[] = [];
  const byShare = new Map<string, HistoryEntry>();
  for (const row of rows) {
    const key = row.shareId || row.id;
    const hit = byShare.get(key);
    if (hit) {
      hit.rows.push(row);
    } else {
      const entry: HistoryEntry = { shareId: key, rows: [row], latest: row };
      entries.push(entry);
      byShare.set(key, entry);
    }
  }
  return entries;
};

/** P2 折中：组内未完成优先——稳定分区，未完成（含时长未知）在前、已看完在后。
 *  只对当前日期组内已加载的条目排序，不跨组、不跨页，接口与 total 语义零改动；
 *  全局置顶需后端排序支持，见方案文档 §6。 */
export const prioritizeUnfinished = (entries: HistoryEntry[]): HistoryEntry[] => {
  const unfinished: HistoryEntry[] = [];
  const finished: HistoryEntry[] = [];
  for (const entry of entries) {
    const row = entry.latest;
    const done = !!row.duration && row.position / row.duration >= 0.9;
    (done ? finished : unfinished).push(entry);
  }
  return [...unfinished, ...finished];
};

/** 纯函数：ISO 时间 → 时间线分组键（today / yesterday / earlier）。
 *  后端已按 updatedAt 倒序，相邻同组聚合即可，跨分页追加也天然有序。 */
export const historyGroupKey = (iso: string): GroupKey => {
  const diff = dayDiff(iso);
  if (diff <= 0) return "today";
  if (diff === 1) return "yesterday";
  return "earlier";
};

/** 把平铺记录按分组键聚合成时间线分组（顺序保持入参顺序） */
export const groupHistory = (rows: PlayHistoryRow[]): HistoryGroup[] => {
  const groups: HistoryGroup[] = [];
  for (const row of rows) {
    const key = historyGroupKey(row.updatedAt);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.rows.push(row);
    } else {
      groups.push({ key, date: key === "earlier" ? formatDate(row.updatedAt, "MM-DD") : "", rows: [row] });
    }
  }
  return groups;
};

/** 条目时间：今天/昨天只显示 HH:mm，更早显示 MM-DD HH:mm（组头已有日期，避免重复） */
const fmtItemTime = (iso: string) => {
  const hm = formatDate(iso, "HH:mm");
  return dayDiff(iso) >= 2 ? `${formatDate(iso, "MM-DD")} ${hm}` : hm;
};

export const routeMeta: RouteMeta = {
  title: "播放历史",
  hideInMenu: true,
  requiresAuth: true,
  purePage: true,
};

export default defineComponent({
  name: "PlayHistoryPage",
  setup() {
    const { t } = useI18n();
    const router = useRouter();
    const list = ref<PlayHistoryRow[]>([]);
    const total = ref(0);
    const page = ref(1);
    const loading = ref(false);
    const inited = ref(false);
    const loadError = ref(false);
    /** 时间线分组（由列表派生，追加分页后自动重算，不改接口排序） */
    const groups = computed(() => groupHistory(list.value));
    /** 折叠状态：默认全展开；整体替换 Set 保证响应式。组内列表始终保留 DOM（仅 hidden），
     *  这样 aria-controls 指向的目标始终存在，屏幕阅读器可正确朗读展开/折叠状态。 */
    const collapsedGroups = ref<Set<string>>(new Set());
    /** 折叠键 = DOM id：earlier 带日期区分，防御后端非严格倒序产生多个 earlier 组时状态串台 */
    const groupDomId = (group: HistoryGroup) =>
      `history-group-${group.key === "earlier" ? group.date : group.key}`;
    const toggleGroup = (id: string) => {
      const next = new Set(collapsedGroups.value);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      collapsedGroups.value = next;
    };
    const isGroupCollapsed = (group: HistoryGroup) => collapsedGroups.value.has(groupDomId(group));
    const groupLabel = (group: HistoryGroup) =>
      group.key === "today"
        ? t("sharePublic.history.groupToday")
        : group.key === "yesterday"
          ? t("sharePublic.history.groupYesterday")
          : group.date;
    /** 集数短标签：S01E02 → E2；第03集 → 走 i18n；其余取文件名主干（纯展示，不改跳转参数） */
    const episodeLabel = (fileName: string) => {
      const en = fileName.match(/[Ee](\d{1,4})/);
      if (en) return `E${Number(en[1])}`;
      const zh = fileName.match(/第\s*(\d{1,4})\s*集/);
      if (zh) return t("sharePublic.history.episodeNumber", { n: Number(zh[1]) });
      return fileName.replace(/\.[^.]+$/, "").slice(0, 14);
    };

    const load = async (reset: boolean) => {
      if (loading.value) return;
      loading.value = true;
      try {
        const next = reset ? 1 : page.value + 1;
        const res = await listPlayHistory({ current: next, size: 20 });
        // 失败已由 api 层 reqToast 提示，这里只流程退出（首屏失败进错误态可重试）
        if (!res?.isSuccess()) {
          if (reset) loadError.value = true;
          return;
        }
        const data = res.getData();
        if (!data) {
          if (reset) loadError.value = true;
          return;
        }
        list.value = reset ? data.records : [...list.value, ...data.records];
        total.value = data.total;
        page.value = data.current;
        inited.value = true;
        loadError.value = false;
      } finally {
        loading.value = false;
      }
    };
    /** 全局未完成置顶（独立接口与历史页分页解耦）：与后端 90% 口径一致，时长未知也算未完成 */
    const unfinished = ref<PlayHistoryRow[]>([]);
    const loadUnfinished = async () => {
      const res = await listUnfinishedPlayHistory();
      if (res?.isSuccess()) unfinished.value = res.getData() || [];
    };
    onMounted(() => {
      load(true);
      loadUnfinished();
    });

    /** 新标签打开作品详情：文件树高亮当前集（fid）+ 顶部「继续播放」横幅（进度随 query 带过去）。
     *  用 router.resolve 取 href 而非手写路径——base 部署下手写会丢 base 前缀（useGithubCallback 同类踩坑）。
     *  新开页保留历史页上下文，用户可连续比对多条记录（竞品一致口径）。 */
    const goDetail = (row: PlayHistoryRow) => {
      const href = router.resolve({
        path: `/share/detail/${row.shareId}`,
        query: {
          fid: row.fid,
          t: String(row.position || 0),
          ...(row.fileName ? { fn: encodeURIComponent(row.fileName) } : {}),
        },
      }).href;
      window.open(href, "_blank", "noopener,noreferrer");
    };

    const handleRemove = (row: PlayHistoryRow) => {
      // useConfirmAction：删除不可恢复，补二次确认（与全站危险操作防线对齐）
      useConfirmAction({
        title: t("sharePublic.history.removeTitle"),
        content: () => t("sharePublic.history.removeContent", { name: row.videoTitle || row.fileName }),
        confirmText: t("sharePublic.history.remove"),
        danger: true,
        onConfirm: async () => {
          const res = await removePlayHistory(row.id);
          if (res?.isSuccess()) {
            list.value = list.value.filter((r) => r.id !== row.id);
            unfinished.value = unfinished.value.filter((r) => r.id !== row.id);
            total.value = Math.max(0, total.value - 1);
          }
        },
      });
    };

    const clearing = ref(false);
    const handleClear = () => {
      if (!list.value.length || clearing.value) return;
      // useConfirmAction：清空不可恢复，补二次确认（与全站危险操作防线对齐）
      useConfirmAction({
        title: t("sharePublic.history.clearTitle"),
        content: () => t("sharePublic.history.clearContent", { n: total.value }),
        confirmText: t("sharePublic.history.clear"),
        danger: true,
        onConfirm: async () => {
          clearing.value = true;
          try {
            const res = await clearPlayHistory();
            if (res?.isSuccess()) {
              list.value = [];
              unfinished.value = [];
              total.value = 0;
            }
          } finally {
            clearing.value = false;
          }
        },
      });
    };

    return () => (
      <div class="play-history-page">
        <LandingHeader />
        <div class="play-history">
          <div class="play-history__head">
            <span class="play-history__title">{t("sharePublic.history.title")}</span>
            {total.value > 0 && (
              <Button type="text" danger size="small" loading={clearing.value} onClick={handleClear}>
                {t("sharePublic.history.clear")}
              </Button>
            )}
          </div>

          {/* 全局未完成置顶：独立接口，与时间线分页解耦；文案复用既有 resume/remaining 键，三语零新增 */}
          {unfinished.value.length > 0 && (
            <section class="play-history__continue">
              <div class="play-history__continue-head">
                <span class="play-history__continue-title">{t("sharePublic.history.resume")}</span>
                <span class="play-history__continue-count">
                  {t("sharePublic.history.groupCount", { n: unfinished.value.length })}
                </span>
              </div>
              <div class="play-history__continue-list">
                {unfinished.value.map((row) => {
                  const pct = row.duration ? Math.min(100, Math.round((row.position / row.duration) * 100)) : 0;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      class="play-history__continue-card"
                      title={row.videoTitle}
                      onClick={() => goDetail(row)}
                    >
                      <img
                        class="play-history__continue-poster"
                        src={tmdbImageUrl(row.posterPath, "w300") || ""}
                        loading="lazy"
                        alt=""
                      />
                      <span class="play-history__continue-name">{row.videoTitle || row.fileName}</span>
                      <span class="play-history__continue-progress">
                        {row.duration
                          ? t("sharePublic.history.remaining", { pct, time: fmtTime(row.duration - row.position) })
                          : t("sharePublic.history.remainingUnknown")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {loadError.value && !loading.value ? (
            <div class="play-history__error">
              <p class="play-history__error-text">{t("sharePublic.history.loadFail")}</p>
              <Button size="small" onClick={() => load(true)}>
                {t("sharePublic.history.retry")}
              </Button>
            </div>
          ) : !inited.value && loading.value ? (
            /* 骨架屏优于孤零零 Spin（page-design §6）：首屏加载用与真实卡片同构的占位 */
            <div class="play-history__skeleton" aria-busy="true">
              {[0, 1, 2].map((i) => (
                <div key={i} class="play-history__skeleton-card">
                  <div class="play-history__skeleton-poster" />
                  <div class="play-history__skeleton-lines">
                    <div class="play-history__skeleton-line is-title" />
                    <div class="play-history__skeleton-line" />
                    <div class="play-history__skeleton-line is-short" />
                  </div>
                </div>
              ))}
            </div>
          ) : inited.value && list.value.length === 0 ? (
            <Empty description={t("sharePublic.history.empty")} />
          ) : (
            <div class="play-history__timeline">
              {groups.value.map((group) => (
                <section
                  key={groupDomId(group)}
                  class={isGroupCollapsed(group) ? "play-history__group is-collapsed" : "play-history__group"}
                >
                  <button
                    type="button"
                    class="play-history__group-head"
                    aria-expanded={!isGroupCollapsed(group)}
                    aria-controls={groupDomId(group)}
                    aria-label={t(
                      isGroupCollapsed(group)
                        ? "sharePublic.history.groupExpandLabel"
                        : "sharePublic.history.groupCollapseLabel",
                      { label: groupLabel(group) }
                    )}
                    onClick={() => toggleGroup(groupDomId(group))}
                  >
                    <span class="play-history__group-dot" aria-hidden="true" />
                    <span class="play-history__group-chevron" aria-hidden="true">▾</span>
                    <span class="play-history__group-label">{groupLabel(group)}</span>
                    <span class="play-history__group-count">{t("sharePublic.history.groupCount", { n: group.rows.length })}</span>
                  </button>
                  <div class="play-history__list" id={groupDomId(group)} hidden={isGroupCollapsed(group)}>
                    {prioritizeUnfinished(aggregateGroupRows(group.rows)).map((entry) => {
                      const row = entry.latest;
                      const pct = row.duration ? Math.min(100, Math.round((row.position / row.duration) * 100)) : 0;
                      const finished = row.duration ? row.position / row.duration >= 0.9 : false;
                      return (
                        <div
                          key={row.id}
                          class="play-history__card"
                          role="link"
                          tabindex={0}
                          onClick={() => goDetail(row)}
                          onKeydown={(e) => {
                            // 子元素（删除按钮）上的键盘事件不触发新开页，避免误触
                            if (e.target !== e.currentTarget) return;
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              goDetail(row);
                            }
                          }}
                        >
                          <div class="play-history__poster-wrap">
                            {/* lazyLoad 非标准属性无任何懒加载效果，改用 HTML 标准 loading="lazy" 使意图真正生效 */}
                            <img class="play-history__poster" src={tmdbImageUrl(row.posterPath, "w300") || ""} loading="lazy" />
                            <div class="play-history__resume-badge">{t("sharePublic.history.resume")}</div>
                          </div>
                          <div class="play-history__body">
                            <div class="play-history__video-title" title={row.videoTitle}>
                              {row.videoTitle || row.fileName}
                            </div>
                            <div class="play-history__file">
                              <span class="play-history__file-name" title={row.fileName}>{row.fileName || "-"}</span>
                              <span class="play-history__platform">{platformText(row.platform, t)}</span>
                            </div>
                            <div class="play-history__progress-wrap">
                              <div class="play-history__progress">
                                <div
                                  class={finished ? "play-history__progress-bar is-finished" : "play-history__progress-bar"}
                                  style={{ '--progress-width': `${pct}%` }}
                                />
                              </div>
                              <span class="play-history__progress-text">
                                {finished
                                  ? t("sharePublic.history.finished")
                                  : row.duration
                                    ? t("sharePublic.history.remaining", { pct, time: fmtTime(row.duration - row.position) })
                                    : t("sharePublic.history.remainingUnknown")}
                              </span>
                            </div>
                            {/* 同作品多集：集数条只在本日期组内聚合，跨天仍分属不同时间线节点 */}
                            {entry.rows.length > 1 && (
                              <div class="play-history__episodes">
                                <span class="play-history__episodes-count">
                                  {t("sharePublic.history.episodesCount", { n: entry.rows.length })}
                                </span>
                                <div class="play-history__episode-list">
                                  {entry.rows.map((ep) => (
                                    <div key={ep.id} class="play-history__episode">
                                      <button
                                        type="button"
                                        class="play-history__episode-open"
                                        title={ep.fileName}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          goDetail(ep);
                                        }}
                                      >
                                        {episodeLabel(ep.fileName)}
                                      </button>
                                      <button
                                        type="button"
                                        class="play-history__episode-remove"
                                        aria-label={t("sharePublic.history.removeEpisode", { name: ep.fileName })}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleRemove(ep);
                                        }}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                            <div class="play-history__foot">
                              <span class="play-history__time">{fmtItemTime(row.updatedAt)}</span>
                              {/* 卡片整体可点：删除按钮需阻止冒泡，否则点删除会顺带新开详情页 */}
                              <span class="play-history__remove" onClick={(e) => e.stopPropagation()}>
                                <Button type="text" danger size="small" onClick={() => handleRemove(row)}>
                                  {t("sharePublic.history.remove")}
                                </Button>
                              </span>
                            </div>
                          </div>
                          {/* 新开页角标独立于标题，卡片任意位置 hover 都能看到（触屏常显） */}
                          <span class="play-history__card-open" aria-hidden="true">↗</span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {loading.value && inited.value && <Spin />}
          {!loading.value && list.value.length < total.value && (
            <div class="play-history__more">
              <Button onClick={() => load(false)}>{t("sharePublic.history.loadMore", { n: total.value - list.value.length })}</Button>
            </div>
          )}
        </div>
      </div>
    );
  },
});
