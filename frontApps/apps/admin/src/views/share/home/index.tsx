/**
 * 资源分享首页
 * 路由：/share/home
 * 职责：搜索、筛选、排序与作品聚合列表展示
 * 子组件：WorkCardItem、LandingHeader、WorkTmdbRematchModal
 * 数据源：作品列表、平台选项、标签选项等分享域接口
 */

import {
  computed,
  defineComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { CloseCircleFilled } from "@ant-design/icons-vue";
import { reqResolve } from "@pkg/utils";
import request from "@/api/request";
import { useCachedConfig } from "@/composables/useCachedConfig";
import { stripLocalePrefix } from "@/locales/localeUrl";
import { Button, Empty, Spin, Select, Input, Pagination } from "@pkg/ui";
import { useModal, usePermissionStore } from "@pkg/core";
import LandingHeader from "@/components/landing/LandingHeader";
import WorkTmdbRematchModal from "@/components/WorkTmdbRematchModal";
import type { RouteMeta } from "@/router/routeMeta";
import {
  PLATFORM_LABELS,
  TMDB_GENRE_OPTIONS,
  YEAR_RANGE_OPTIONS,
  ORIGIN_COUNTRY_OPTIONS,
  SHARE_MODAL_WIDTH,
  translateOptions,
} from "@/constants/share";
import {
  listItems,
  type ShareTagItem,
  type ShareTagTypeItem,
  type SharePlatformOption,
  type ShareItemCard,
  type WorkListParams,
} from "@/api/share";
import WorkCardItem from "./components/WorkCardItem";
import "./index.scss";

// 每页条数默认值：列表请求与分页器共用（0924 用户需求：分页器支持改条数）
const PAGE_SIZE = 20;
/** 分页器可选的每页条数（字符串形态供 @pkg/ui Pagination）；同 0924 的 10/20/50/100 口径 */
const PAGE_SIZE_OPTIONS = ["10", "20", "50", "100"];
/** 分页器显示阈值 = 最小可选页容量：只要作品数超过它，就保留分页器（含 sizeChanger）。
 *  不能用「total > 当前 pageSize」——用户切到 100 条/页会把切换入口一起藏掉（85 条标签实测）。 */
const PAGINATION_MIN_TOTAL = Math.min(...PAGE_SIZE_OPTIONS.map(Number));

// 过滤器数据源本地持久化（.docs/12-15/过滤器数据源本地持久化与静默更新方案.md）：
// 标签/平台这类配置数据首帧从 localStorage 水合，后台静默刷新，失败保留旧值不弹提示。
// fetcher 走底层 request + reqResolve（不挂 reqToast），确保后台刷新失败不打扰用户。
type PlatformFilterOption = { value: string; label: string; labelKey: string };
type FilterKey = "tags" | "platforms";
const FILTER_STORAGE_KEY: Record<FilterKey, string> = {
  tags: "share:home:tags:v1",
  platforms: "share:home:platforms:v1",
};
/** 用户是否主动改过标签筛选；值=选中的 tagId（""=主动选「全部标签」），null=从未选过 */
const TAG_CHOICE_KEY = "share:home:tag-choice:v1";
const DEFAULT_TAG_NAME = "剧集";

const PLATFORM_ALL_OPTION: PlatformFilterOption = {
  value: "",
  label: "全部平台",
  labelKey: "dict.platformAll",
};

const isTagList = (v: unknown): v is ShareTagItem[] =>
  Array.isArray(v) &&
  v.every(
    (x) =>
      x &&
      typeof x === "object" &&
      typeof (x as ShareTagItem).id === "string" &&
      typeof (x as ShareTagItem).name === "string",
  );
const isPlatformList = (v: unknown): v is PlatformFilterOption[] =>
  Array.isArray(v) &&
  v.every(
    (x) =>
      x &&
      typeof x === "object" &&
      typeof (x as PlatformFilterOption).value === "string" &&
      typeof (x as PlatformFilterOption).label === "string" &&
      typeof (x as PlatformFilterOption).labelKey === "string",
  );

// 从作品/详情页返回时恢复列表现场（页码/全部筛选/滚动位置/列表数据/下拉选项）。
// 仅在去往作品页与详情页时写入快照，其他离开目标清除，保证从导航重新进入时回到首屏。
// 0930：快照携带列表数据本体，返回时 setup 内同步水合（零请求零骨架，不触发刷新）。
// key 带 v2：数据契约版本变更即换 key，旧格式快照自然失效，不做格式兼容。
// 导出供详情页硬删除后失效快照（快照里的卡片已物理不存在，恢复会造成死链）
export const SHARE_HOME_LIST_SNAPSHOT_KEY = "share-home:list-snapshot:v2";
const LIST_SNAPSHOT_KEY = SHARE_HOME_LIST_SNAPSHOT_KEY;
// 快照只是首帧加速 + 筛选/滚动位置的载体：页码另由 URL ?page= 兜底（跨刷新/新标签/存储禁用/快照过期
// 都能回到原页），数据陈旧由 buildId + 水合后 SWR 校验纠正，所以 TTL 放宽到 24 小时——
// 用户在详情页待多久都不影响回显；即便超 TTL，页码仍由 URL 保证
const LIST_SNAPSHOT_TTL = 24 * 60 * 60 * 1000;

interface ListSnapshot {
  page: number;
  keyword: string;
  platform: string;
  sort: string;
  genre: string;
  country: string;
  yearRange: string;
  tagId: string;
  scrollTop: number;
  savedAt: number;
  /** 写入时的构建号；读取时比对，跨版本旧快照自动废弃（方案见 .docs/12-08/首页列表快照根治方案.md） */
  buildId: string;
  works: ShareItemCard[];
  worksTotal: number;
  pageSize: number;
  tags: ShareTagItem[];
  platforms: { value: string; label: string; labelKey: string }[];
}

function clearListSnapshotStorage() {
  try {
    sessionStorage.removeItem(LIST_SNAPSHOT_KEY);
  } catch {
    // 隐私模式/禁用存储时静默降级：快照只是加速手段，不能阻断页面
  }
}

function readListSnapshot(): ListSnapshot | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(LIST_SNAPSHOT_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let snapshot: ListSnapshot;
  try {
    snapshot = JSON.parse(raw) as ListSnapshot;
  } catch {
    clearListSnapshotStorage();
    return null;
  }
  // 结构校验：解析成功但被旧版本/扩展写坏的快照同样不能在 setup 里水合，
  // 否则 keyword/works/tags 等字段 undefined 会直接让整页初始化失败。
  const valid =
    !!snapshot &&
    typeof snapshot === "object" &&
    Number.isFinite(snapshot.savedAt) &&
    typeof snapshot.buildId === "string" &&
    Number.isFinite(snapshot.page) &&
    Number.isFinite(snapshot.worksTotal) &&
    Number.isFinite(snapshot.pageSize) &&
    Array.isArray(snapshot.works) &&
    Array.isArray(snapshot.tags) &&
    Array.isArray(snapshot.platforms);
  if (!valid) {
    clearListSnapshotStorage();
    return null;
  }
  // 构建号不符 = 快照由旧版本代码写入，结构/数据契约可能已变，直接废弃走真实请求
  if (snapshot.buildId !== import.meta.env.VITE_APP_SNAPSHOT_BUILD_ID) {
    clearListSnapshotStorage();
    return null;
  }
  if (Date.now() - snapshot.savedAt > LIST_SNAPSHOT_TTL) return null;
  return snapshot;
}

export const routeMeta: RouteMeta = {
  title: "资源分享",
  icon: "Share",
  order: 8,
  requiresAuth: false,
  hideInMenu: true,
  purePage: true,
  // 首页把页码/筛选同步进 URL，翻页时 query 变化不得重挂组件（否则筛选 ref 归零）
  queryStable: true,
  description: "攒点工具资源分享社区：影视、剧集、动漫、游戏、书籍等网盘资源聚合，多平台多版本按影片聚合浏览。",
  keywords: ["网盘资源", "资源分享", "影视资源", "剧集", "动漫", "游戏", "夸克", "百度网盘", "阿里云盘"],
};

export default defineComponent({
  name: "ShareHome",
  setup() {
    // ---- 组合式 API / URL query 解析（深链分享：筛选条件可写进 URL）----
    const { t } = useI18n();
    const route = useRoute();
    const router = useRouter();
    // URL 上的页码（?page=n）：作为页码的第二道事实来源——sessionStorage 被禁用/跨版本失效/
    // 刷新重进时仍能回到原页；快照命中时优先走零请求水合
    const urlPage = (() => {
      const n = Number.parseInt(String(route.query.page ?? ""), 10);
      return Number.isFinite(n) && n > 0 ? n : 0;
    })();
    // 筛选参数同样落 URL（?keyword=&platform=&sort=&genre=&country=&year=&tag=）：
    // 翻页只改 ?page 时不再丢筛选，刷新/新标签/浏览器前进后退也能还原同一筛选视图。
    // 快照仍是首帧加速载体；URL 显式带筛选时以 URL 为准（见下方 snapshot 命中条件）。
    const readQueryString = (key: string) => {
      const raw = route.query[key];
      return typeof raw === "string" ? raw.trim() : "";
    };
    const urlFilters = {
      keyword: readQueryString("keyword"),
      platform: readQueryString("platform"),
      sort: readQueryString("sort"),
      genre: readQueryString("genre"),
      country: readQueryString("country"),
      yearRange: readQueryString("year"),
      tagId: readQueryString("tag"),
    };
    // ---- 筛选状态：关键词 / 平台 / 排序 / 窄屏标记（初值来自 URL query）----
    const permissionStore = usePermissionStore();
    const keyword = ref(urlFilters.keyword);
    const selectedPlatform = ref(urlFilters.platform);
    // 平台筛选项动态化（2026-09-19）：按库内实际有资源的平台生成，避免「选中即空结果」的死选项；
    // 2026-12-15 起数据源走 useCachedConfig：首帧从 localStorage 水合，后台静默刷新。
    // 加载失败回落全平台常量（PLATFORM_OPTIONS 语义），不弹提示。
    const platformFilter = useCachedConfig<PlatformFilterOption[]>({
      key: FILTER_STORAGE_KEY.platforms,
      fallback: [PLATFORM_ALL_OPTION],
      validate: isPlatformList,
      fetcher: async () => {
        try {
          const res = await reqResolve<SharePlatformOption[]>(request.get("/api/share/platforms"));
          if (!res?.isSuccess()) return null;
          const list = res.getData() ?? [];
          if (!list.length) return null;
          return [
            PLATFORM_ALL_OPTION,
            ...list.map((p) => ({
              value: p.platform,
              label: PLATFORM_LABELS[p.platform] ?? p.platform,
              labelKey: "dict.platform." + p.platform,
            })),
          ];
        } catch {
          return null;
        }
      },
    });
    const platformOptions = platformFilter.data;
    // 默认最新收录（2026-11-25 用户改档，替代 2026-09-19 的评分最高默认）；无评分的组由后端垫底
    const selectedSort = ref(urlFilters.sort || "createdAt");
    // 标签数据源走 useCachedConfig（首帧缓存水合 + 后台静默刷新）
    const tagFilter = useCachedConfig<ShareTagItem[]>({
      key: FILTER_STORAGE_KEY.tags,
      fallback: [],
      validate: isTagList,
      fetcher: async () => {
        try {
          const res = await reqResolve<ShareTagTypeItem[]>(request.get("/api/share/tag/list"));
          if (!res?.isSuccess()) return null;
          return (res.getData() ?? []).flatMap((t) => t.tags);
        } catch {
          return null;
        }
      },
    });
    const tagList = tagFilter.data;

    // 筛选区专用窄屏断点（≤480：真手机仍降为 middle 规格，桌面缩放不再误触发降档）。
    // 卡片网格保持 640 断点防海报单列塌陷（见 index.scss 卡片网格段）——两处断点刻意不一致
    const narrowQuery = window.matchMedia("(max-width: 480px)");
    const isNarrowViewport = ref(narrowQuery.matches);
    const syncNarrowViewport = () => {
      isNarrowViewport.value = narrowQuery.matches;
    };
    onMounted(() => {
      narrowQuery.addEventListener("change", syncNarrowViewport);
      window.addEventListener("resize", syncNarrowViewport);
    });
    onBeforeUnmount(() => {
      narrowQuery.removeEventListener("change", syncNarrowViewport);
      window.removeEventListener("resize", syncNarrowViewport);
    });

    // 标签筛选下拉（单选；空值=不过滤）。首项空值选项承载「全部标签」文案：
    // Select 初始值为 ""，没有匹配选项时显示空白而非 placeholder，与其他筛选下拉同模式
    // ---- 筛选项派生：标签 / 排序 / 类型 / 国家 / 年份区间 的选项与切换 ----
    const TAG_OPTIONS = computed(() => [
      { label: "全部标签", labelKey: "sharePublic.homeList.allTags", value: "" },
      ...tagList.value.map((tag) => ({ label: tag.name, labelKey: "", value: tag.id })),
    ]);

    // 默认剧集 + 记住用户选择（.docs/12-15/过滤器数据源本地持久化与静默更新方案.md）
    // 用户选择记录：null=从未主动选过（可注入默认剧集）；""=主动选了「全部标签」；其他=选中的 tagId
    const readTagChoice = (): string | null => {
      try {
        return localStorage.getItem(TAG_CHOICE_KEY);
      } catch {
        return null;
      }
    };
    const writeTagChoice = (tagId: string) => {
      try {
        localStorage.setItem(TAG_CHOICE_KEY, tagId);
      } catch {
        /* 隐私模式静默降级 */
      }
    };

    const selectedTagId = ref(urlFilters.tagId);
    // 默认剧集的 id 从数据源按 name 匹配（跨环境 id 不同，不硬编码）；找不到则无默认（降级不报错）
    const defaultTagId = computed(
      () => tagList.value.find((t) => t.name === DEFAULT_TAG_NAME)?.id ?? "",
    );
    // 默认剧集注入 watch 定义在所有依赖（snapshot/loadWorks/worksLoaded）就绪之后，见快照水合段末尾。
    let defaultTagApplied = false;

    const handleTagChange = async (tagId?: string) => {
      selectedTagId.value = tagId ?? "";
      // 用户主动改动即落记录：即使选回「全部标签」也要记住，避免刷新后反弹回默认剧集
      defaultTagApplied = true;
      writeTagChoice(selectedTagId.value);
      await loadWorks(1);
    };

    const SORT_OPTIONS = [
      { label: "最新收录", labelKey: "sharePublic.homeList.sortLatest", value: "createdAt" },
      { label: "浏览最多", labelKey: "sharePublic.homeList.sortViews", value: "viewCount" },
      { label: "最近更新", labelKey: "sharePublic.homeList.sortUpdated", value: "updatedAt" },
      { label: "评分最高", labelKey: "sharePublic.homeList.sortRating", value: "rating" },
    ];

    // R5 TMDB 元数据筛选（genre 白名单/年代区间映射 yearFrom-yearTo）
    const selectedGenre = ref(urlFilters.genre);
    const selectedCountry = ref(urlFilters.country);
    const selectedYearRange = ref(urlFilters.yearRange);

    // 国家/地区筛选：首项空值选项承载「全部国家/地区」文案——Select 初始值为 ""，
    // 没有匹配选项时显示空白而非 placeholder，与其他筛选下拉同模式（TAG_OPTIONS 同款）
    const COUNTRY_OPTIONS = [
      { label: "全部国家/地区", value: "", labelKey: "shareAdmin.filter.countryAll" },
      ...ORIGIN_COUNTRY_OPTIONS,
    ];

    const yearRangeToParams = (value: string) => {
      if (!value) return {};
      if (value.endsWith("-")) return { yearFrom: Number(value.slice(0, -1)) };
      if (value.startsWith("-")) return { yearTo: Number(value.slice(1)) };
      const [from, to] = value.split("-");
      return { yearFrom: Number(from), yearTo: Number(to) };
    };

    const scrollToTop = () => {
      // 即时回顶（不用 smooth）：部分嵌入式/降级动效环境会丢弃平滑滚动动画，
      // 导致翻页后停留在原位（0924 自测踩中）；列表翻页即时跳顶也是电商列表惯例
      document.querySelector(".main-layout__page-only")?.scrollTo({
        top: 0,
      });
    };

    const getScrollContainer = () =>
      document.querySelector<HTMLElement>(".main-layout__page-only");

    // 作品聚合列表（唯一视图）
    // ---- 列表数据状态：作品 / 总数 / 页码 / 加载态 / 快照标记 ----
    const works = ref<ShareItemCard[]>([]);
    const worksTotal = ref(0);
    const worksPage = ref(1);
    const worksLoading = ref(false);
    // 每页条数（0924：分页器条/页下拉可选 10/20/50/100；默认值随快照保存/恢复）
    const pageSize = ref(PAGE_SIZE);
    // 首查完成标记：进入页面时列表为空 + loading=false 会闪「暂无」空态，
    // 首查出结果前必须渲染加载骨架，而不是空态
    const worksLoaded = ref(false);

    // 列表状态同步到 URL query：page + 全部非默认筛选。
    // 浏览器返回/刷新/新标签都能还原同一页同一筛选；replace 不改写历史栈。
    // 注意：ShareHome 路由声明 queryStable，query 变化不会重挂组件，翻页不会清空筛选 ref。
    const LIST_QUERY_KEYS = ["page", "keyword", "platform", "sort", "genre", "country", "year", "tag"] as const;
    const buildListQuery = (page: number) => {
      const next: Record<string, string> = {};
      if (page > 1) next.page = String(page);
      if (keyword.value) next.keyword = keyword.value;
      if (selectedPlatform.value) next.platform = selectedPlatform.value;
      if (selectedSort.value && selectedSort.value !== "createdAt") next.sort = selectedSort.value;
      if (selectedGenre.value) next.genre = selectedGenre.value;
      if (selectedCountry.value) next.country = selectedCountry.value;
      if (selectedYearRange.value) next.year = selectedYearRange.value;
      if (selectedTagId.value) next.tag = selectedTagId.value;
      return next;
    };
    const syncListQuery = (page: number) => {
      const next = buildListQuery(page);
      const current: Record<string, string> = {};
      for (const key of LIST_QUERY_KEYS) {
        const raw = route.query[key];
        if (typeof raw === "string" && raw) current[key] = raw;
      }
      const same =
        Object.keys(next).length === Object.keys(current).length &&
        Object.entries(next).every(([k, v]) => current[k] === v);
      if (same) return;
      const query: Record<string, any> = { ...route.query };
      for (const key of LIST_QUERY_KEYS) delete query[key];
      Object.assign(query, next);
      void router.replace({ query });
    };

    // ---- 列表加载：构造 query → 分页拉取 → 写回 URL；SSR 水合校验 + 快照恢复 ----
    const loadWorks = async (page = 1) => {
      worksLoading.value = true;
      try {
        const res = await listItems({
          keyword: keyword.value || undefined,
          sort: selectedSort.value || undefined,
          platform: selectedPlatform.value || undefined,
          genre: selectedGenre.value || undefined,
          country: selectedCountry.value || undefined,
          ...yearRangeToParams(selectedYearRange.value),
          // listWorks 契约是数组（内部 join 逗号串）；单选 id 必须包成数组，
          // 否则字符串没有 .join，选中标签后所有筛选请求同步抛错、列表静默不动
          tagIds: selectedTagId.value ? [selectedTagId.value] : undefined,
          current: page,
          size: pageSize.value,
        });
        if (res?.isSuccess()) {
          const data = res.getData();
          if (data) {
            works.value = data.records;
            worksTotal.value = data.total;
            worksPage.value = data.current;
            // 页码落 URL：返回/刷新/新标签都能回到第 n 页（仅请求成功时同步，失败保留 URL 原值）
            syncListQuery(data.current);
          }
        }
      } finally {
        worksLoading.value = false;
        worksLoaded.value = true;
      }
      scrollToTop();
    };

    // 快照水合后的后台静默校验（SWR 模式）：首帧用水合快照渲染（零请求零骨架），
    // 挂载后拉一次真实数据，若与快照有差异则用真实数据无感替换（不设 loading、不闪骨架、不动滚动）。
    // 根治「同版本内数据被写操作变更（重匹配/刮削/上下架等）后，残留快照仍水合出旧卡」——
    // 不依赖每个写操作都记得清快照，而是从读侧统一兜底。方案见 .docs/12-08/首页列表快照根治方案.md
    const revalidateHydrated = async (
      page: number,
      hydratedWorks: ShareItemCard[],
    ) => {
      try {
        const res = await listItems({
          keyword: keyword.value || undefined,
          sort: selectedSort.value || undefined,
          platform: selectedPlatform.value || undefined,
          genre: selectedGenre.value || undefined,
          country: selectedCountry.value || undefined,
          ...yearRangeToParams(selectedYearRange.value),
          tagIds: selectedTagId.value ? [selectedTagId.value] : undefined,
          current: page,
          size: pageSize.value,
          // cache-buster：绕过 CF 边缘 s-maxage=300 缓存，确保拿到回源真实数据。
          // 后端 items 用 ctx.query 白名单取值，该参数被忽略，不影响契约。
          _rv: Date.now(),
        } as WorkListParams & { _rv: number });
        if (!res?.isSuccess()) return;
        const data = res.getData();
        if (!data) return;
        // 竞态守卫：校验在途期间用户可能搜索/翻页/筛选，此时 loadWorks 已把 works.value
        // 换成新数组；引用不再等于水合快照即说明用户已操作，丢弃本次校验避免覆盖新结果。
        if (works.value !== hydratedWorks) return;
        // 签名比对：仅数据真有差异时替换，避免同数据触发无谓重渲染（hover 态等）。
        // 覆盖 id/大小/版本数/标题——旧卡被摘边后 id 必然变化，可检出。
        const signature = (list: ShareItemCard[]) =>
          list
            .map((w) => `${w.id}|${w.totalSize}|${w.versionCount}|${w.title}`)
            .join(";");
        if (signature(data.records) === signature(hydratedWorks)) return;
        works.value = data.records;
        worksTotal.value = data.total;
        worksPage.value = data.current;
      } catch {
        // 校验失败静默：快照数据仍可用，不打断用户浏览
      }
    };

    const saveListSnapshot = () => {
      const snapshot: ListSnapshot = {
        page: worksPage.value,
        keyword: keyword.value,
        platform: selectedPlatform.value,
        sort: selectedSort.value,
        genre: selectedGenre.value,
        country: selectedCountry.value,
        yearRange: selectedYearRange.value,
        tagId: selectedTagId.value,
        scrollTop: getScrollContainer()?.scrollTop ?? 0,
        savedAt: Date.now(),
        buildId: import.meta.env.VITE_APP_SNAPSHOT_BUILD_ID,
        works: works.value,
        worksTotal: worksTotal.value,
        pageSize: pageSize.value,
        tags: tagList.value,
        platforms: platformOptions.value,
      };
      try {
        sessionStorage.setItem(LIST_SNAPSHOT_KEY, JSON.stringify(snapshot));
      } catch {
        // 配额溢出/隐私模式写入失败不能阻断路由离开
      }
    };

    const clearListSnapshot = () => clearListSnapshotStorage();

    onBeforeRouteLeave((to) => {
      // 作品卡进 /share/work/:tmdbId、卡片兜底进 /share/detail/:id 保留现场；其他离开目标清除。
      // 必须剥掉 /en、/ja 语言前缀再判断——否则英文/日文站离场时快照会被误清，返回直接掉回第 1 页
      const targetPath = stripLocalePrefix(to.path);
      if (targetPath.startsWith("/share/work/") || targetPath.startsWith("/share/detail/")) {
        saveListSnapshot();
      } else {
        clearListSnapshot();
      }
    });

    // 0930 详情/作品页返回：快照在 setup 内同步水合——首帧即完整列表（零请求零骨架
    // 不触发刷新），滚动位置等挂载后还原。
    // 带词进入（落地页搜索）时：只要快照关键词与 URL 关键词一致也允许水合，返回不再丢页码；
    // 快照页码与 URL 页码不一致时以 URL 为准（走真实请求拉该页）
    const queryKeyword =
      typeof route.query.keyword === "string" ? route.query.keyword.trim() : "";
    const rawSnapshot = readListSnapshot();
    // URL 显式携带筛选参数时以 URL 为准：避免旧快照的筛选/页码覆盖用户当前深链视图。
    // 只带 ?page= 的旧链接不参与筛选比对（快照仍负责还原筛选，页面仅补页码）。
    const urlHasFilterParams = LIST_QUERY_KEYS.some(
      (key) => key !== "page" && Boolean(readQueryString(key)),
    );
    const snapshotMatchesUrlFilters =
      !urlHasFilterParams ||
      Boolean(
        rawSnapshot &&
          rawSnapshot.keyword === urlFilters.keyword &&
          rawSnapshot.platform === urlFilters.platform &&
          rawSnapshot.sort === (urlFilters.sort || "createdAt") &&
          rawSnapshot.genre === urlFilters.genre &&
          (rawSnapshot.country ?? "") === urlFilters.country &&
          rawSnapshot.yearRange === urlFilters.yearRange &&
          rawSnapshot.tagId === urlFilters.tagId,
      );
    const snapshot =
      rawSnapshot &&
      (!queryKeyword || rawSnapshot.keyword === queryKeyword) &&
      (urlPage === 0 || rawSnapshot.page === urlPage) &&
      snapshotMatchesUrlFilters
        ? rawSnapshot
        : null;
    if (snapshot) {
      keyword.value = snapshot.keyword;
      selectedPlatform.value = snapshot.platform;
      selectedSort.value = snapshot.sort;
      selectedGenre.value = snapshot.genre;
      selectedCountry.value = snapshot.country ?? "";
      selectedYearRange.value = snapshot.yearRange;
      selectedTagId.value = snapshot.tagId;
      works.value = snapshot.works;
      worksTotal.value = snapshot.worksTotal;
      worksPage.value = snapshot.page;
      pageSize.value = snapshot.pageSize;
      // 水合恢复的页码也写回 URL：从详情页点站内导航（而非浏览器返回）回到列表时 URL 无 ?page=，
      // 补上之后用户再刷新/再新标签打开才不会掉回第 1 页
      syncListQuery(snapshot.page);
      worksLoaded.value = true;
      // 快照里的下拉选项灌进 hook（seed 不写缓存、不触发请求），后台刷新会再纠正陈旧数据
      tagFilter.seed(snapshot.tags);
      platformFilter.seed(snapshot.platforms);
      clearListSnapshot();
    }

    // 默认剧集注入：优先级 URL ?tag= > 快照 tagId > 用户选择记录 > 默认剧集。
    // 放在此处（快照水合后、onMounted 前）确保 immediate 时所有依赖已就绪。
    // 覆盖两种情况：① 缓存首帧已有标签 → 同步注入；② 缓存未命中、后台刷新后才有标签 → watch 补注入。
    watch(
      [tagList, defaultTagId],
      () => {
        if (defaultTagApplied) return;
        if (urlFilters.tagId || snapshot?.tagId) return;
        if (readTagChoice() !== null) return;
        if (selectedTagId.value || !defaultTagId.value) return;
        selectedTagId.value = defaultTagId.value;
        defaultTagApplied = true;
        // 标签数据晚于首查返回时补拉一次，使默认剧集真正生效（首屏查询已发出）
        if (worksLoaded.value) void loadWorks(1);
      },
      { immediate: true },
    );

    onMounted(async () => {
      // 快照返回：列表已在 setup 同步水合，首帧零请求；仅还原滚动位置，
      // 并在后台静默校验一次真实数据（SWR），纠正同版本内的陈旧快照（如重匹配后残留的旧卡）。
      // hook 数据源在各自 onMounted 里后台静默刷新，无需这里 await。
      if (snapshot) {
        await nextTick();
        getScrollContainer()?.scrollTo({ top: snapshot.scrollTop });
        void revalidateHydrated(snapshot.page, snapshot.works);
        return;
      }
      // 标签数据源：缓存命中时首帧已有值（默认剧集已在 watch 注入）；未命中时等一次后台刷新，
      // 确保默认剧集在首查前落地，避免首屏查全部再补拉。失败（fetcher 返回 null）不阻断首查。
      if (!tagFilter.loaded.value) await tagFilter.refresh();
      // URL 带页码（?page=n，来自返回/刷新/深链）：按该页拉取，不回到第 1 页
      const pageToLoad = urlPage || 1;
      // 落地页搜索带词进入：显式用户意图，直接按词检索作品
      if (queryKeyword) {
        keyword.value = queryKeyword;
        clearListSnapshot();
        await loadWorks(pageToLoad);
        return;
      }
      await loadWorks(pageToLoad);
    });

    // ---- 筛选交互：搜索 / 各条件切换 / 分页 / 清空（统一重置页码并重载）----
    const handleSearch = async () => {
      await loadWorks(1);
    };

    // 搜索框 × 清空：v-model 归零后需主动重拉，否则输入框空了列表还停在旧关键词结果。
    // 用 watch 监听「非空→空」跃迁而非 change 事件——antd Input 点 × 时 change.target 是清除图标，
    // 不是 input，读 target.value 拿不到空串。
    watch(keyword, (val, prev) => {
      if (prev && !val) void handleSearch();
    });

    // 筛选重置：任一关键词/下拉非默认值即显示「清空筛选」，一键回到全量首屏。
    const hasActiveFilter = computed(
      () =>
        Boolean(keyword.value) ||
        Boolean(selectedPlatform.value) ||
        selectedSort.value !== "createdAt" ||
        Boolean(selectedGenre.value) ||
        Boolean(selectedCountry.value) ||
        Boolean(selectedYearRange.value) ||
        // 默认剧集是页面默认态，不算激活筛选（避免一进页面就显示清空 ×）
        (Boolean(selectedTagId.value) && selectedTagId.value !== defaultTagId.value),
    );
    const clearFilters = async () => {
      keyword.value = "";
      selectedPlatform.value = "";
      selectedSort.value = "createdAt";
      selectedGenre.value = "";
      selectedCountry.value = "";
      selectedYearRange.value = "";
      selectedTagId.value = "";
      // 清空全部筛选也把标签归空记为「用户主动选择」，避免刷新后反弹回默认剧集
      defaultTagApplied = true;
      writeTagChoice("");
      clearListSnapshotStorage();
      await handleSearch();
    };

    const handlePlatformChange = async (platform: string) => {
      selectedPlatform.value = platform;
      await loadWorks(1);
    };

    // FR-4 排序切换：回第一页重拉，排序状态随快照保存（返回时保持用户选的排序）
    // 注意：UiSelect 的 v-model 生效后 update:modelValue 先于 change 更新 selectedSort，
    // 这里不能再做 sort === selectedSort 同值守卫（会吞掉真实切换），同值点击由 rc-select 不派发 change 保证
    const handleSortChange = async (sort: string) => {
      selectedSort.value = sort;
      await loadWorks(1);
    };

    const handleGenreChange = async (genre: string) => {
      selectedGenre.value = genre;
      await loadWorks(1);
    };

    // allowClear 清空时 antd 回传 undefined，?? "" 兜底保持 ref<string> 与下游筛选口径
    const handleCountryChange = async (country: string | undefined) => {
      selectedCountry.value = country ?? "";
      await loadWorks(1);
    };

    const handleYearRangeChange = async (range: string | undefined) => {
      selectedYearRange.value = range ?? "";
      await loadWorks(1);
    };

    // 0924 用户需求：标准分页器 + 支持修改每页条数。
    // antd-vue 改条数时会重算 current 并 emit change(current, size)——单入口同时拿新页码/新条数，
    // 不另挂 onShowSizeChange（避免双重请求）；sizeChanged 时同页也要重载
    const handlePageChange = async (page: number, size: number) => {
      const newSize = Number(size) || pageSize.value;
      const sizeChanged = newSize !== pageSize.value;
      pageSize.value = newSize;
      if (worksLoading.value) return;
      if (!sizeChanged && page === worksPage.value) return;
      await loadWorks(page);
    };

    // 首查加载骨架：与卡片网格同 3:4 比例的呼吸占位块
    // ---- 渲染辅助：骨架屏 / 重匹配入口 / 主渲染 ----
    const SKELETON_COUNT = 12;
    const renderSkeletons = () =>
      Array.from({ length: SKELETON_COUNT }, (_, i) => (
        <div key={i} class="share-home__skeleton" />
      ));

    // 作品卡右键（触屏为卡片按钮）：重新匹配 TMDB，仅管理员可见；
    // 成功后重拉列表并清快照，避免 sessionStorage 恢复出旧卡
    const openRematch = (work: ShareItemCard) => {
      let modal: { close?: () => void } | null = null;
      modal = useModal({
        title: t("shareAdmin.actions.rematchTmdb"),
        width: SHARE_MODAL_WIDTH.WORK_REMATCH,
        rootClassName: "work-rematch-modal-wrapper",
        centered: true,
        content: () => (
          <WorkTmdbRematchModal
            work={work}
            onSuccess={() => {
              clearListSnapshotStorage();
              void loadWorks(worksPage.value);
            }}
            onClose={() => modal?.close?.()}
          />
        ),
      });
    };

    return () => (
      <div class="share-home">
        <LandingHeader />
        <main class="share-home__main">
          <h1 class="share-home__sr-only">{t("sharePublic.homeList.pageTitle")}</h1>
          <section class="share-home__hero" aria-label={t("sharePublic.homeList.heroLabel")}>
            <div class="share-home__search">
              {/* 输入框 + 搜索按钮编组：按钮永远同行贴着输入框，不被下拉挤到下一行 */}
              <div class="share-home__search-group">
                <Input
                  class="share-home__search-input"
                  aria-label={t("sharePublic.homeList.searchAria")}
                  v-model={keyword.value}
                  placeholder={t("sharePublic.homeList.searchPlaceholder")}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  onPressEnter={handleSearch}
                  /* @pkg/ui Input 包装未透传 slots，suffix 走 attrs 透传给底层 AntInput（其 props.suffix 优先于同名 slot） */
                  suffix={
                    hasActiveFilter.value ? (
                      <CloseCircleFilled
                        class="share-home__clear-filters-icon"
                        title={t("sharePublic.homeList.clearFilters")}
                        aria-label={t("sharePublic.homeList.clearFilters")}
                        onClick={clearFilters}
                      />
                    ) : undefined
                  }
                />
                {/* Button 的 size 联合无 "middle"（antd Button 默认档 default 即 32px 中等高度，与 middle 视觉一致） */}
                <Button
                  class="share-home__search-btn"
                  type="primary"
                  size={isNarrowViewport.value ? "default" : "large"}
                  onClick={handleSearch}
                >
                  {t("sharePublic.home.search")}
                </Button>
              </div>
              {/* 筛选下拉独立一行（flex-wrap：过窄时自动换行） */}
              <div class="share-home__filters">
                <Select
                  class="share-home__platform-select"
                  ariaLabel={t("shareAdmin.col.platform")}
                  v-model={selectedPlatform.value}
                  options={translateOptions(platformOptions.value, t)}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  placeholder={t("dict.platformAll")}
                  onChange={handlePlatformChange}
                />
                <Select
                  class="share-home__sort-select"
                  ariaLabel={t("sharePublic.homeList.sortLabel")}
                  v-model={selectedSort.value}
                  options={translateOptions(SORT_OPTIONS, t)}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  onChange={handleSortChange}
                />
                {/* R5 TMDB 元数据筛选：类型 + 年代 */}
                <Select
                  class="share-home__genre-select"
                  ariaLabel={t("shareAdmin.col.type")}
                  v-model={selectedGenre.value}
                  options={translateOptions(TMDB_GENRE_OPTIONS, t)}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  placeholder={t("perm.common.all")}
                  onChange={handleGenreChange}
                />
                <Select
                  class="share-home__country-select"
                  ariaLabel={t("shareAdmin.filter.country")}
                  v-model={selectedCountry.value}
                  options={translateOptions(COUNTRY_OPTIONS, t)}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  placeholder={t("shareAdmin.filter.countryAll")}
                  allowClear
                  onChange={handleCountryChange}
                />
                <Select
                  class="share-home__year-select"
                  ariaLabel={t("sharePublic.homeList.yearLabel")}
                  v-model={selectedYearRange.value}
                  options={translateOptions(YEAR_RANGE_OPTIONS, t)}
                  size={isNarrowViewport.value ? "middle" : "large"}
                  placeholder={t("dict.yearAll")}
                  allowClear
                  onChange={handleYearRangeChange}
                />
                {/* 标签筛选（单选） */}
                {TAG_OPTIONS.value.length > 0 && (
                  <Select
                    class="share-home__tag-select"
                    ariaLabel={t("sharePublic.homeList.tagLabel")}
                    v-model={selectedTagId.value}
                    options={translateOptions(TAG_OPTIONS.value, t)}
                    size={isNarrowViewport.value ? "middle" : "large"}
                    placeholder={t("sharePublic.homeList.allTags")}
                    allowClear
                    onChange={handleTagChange}
                  />
                )}
              </div>
            </div>
          </section>

          {/* 作品聚合视图（唯一列表）：点卡片进入作品详情页 */}
          <Spin spinning={worksLoading.value}>
            {!worksLoaded.value ? (
              <div class="share-home__grid" aria-busy="true">
                {renderSkeletons()}
              </div>
            ) : works.value.length === 0 ? (
              <Empty description={t("sharePublic.homeList.emptyWorks")} />
            ) : (
              <>
                {worksTotal.value > 0 && (
                  <h2 class="share-home__count">{t("sharePublic.home.worksCount", { n: worksTotal.value })}</h2>
                )}
                <div class="share-home__grid">
                  {works.value.map((work) => (
                    <WorkCardItem
                      key={work.groupKey || work.id}
                      work={work}
                      canRematch={permissionStore.hasPermission("share:manage")}
                      onRematch={openRematch}
                    />
                  ))}
                </div>
                {/* 0924：标准分页器（@pkg/ui 二次封装，主题色联动），支持页码跳转与条/页切换。
                    显示条件用最小页容量而非当前 pageSize：切到 100 条/页时仍保留 sizeChanger，
                    用户能切回小页；仅总数 ≤ 最小页容量（真正只有 1 页）才隐藏。 */}
                {worksTotal.value > PAGINATION_MIN_TOTAL && (
                  <div class="share-home__pagination">
                    <Pagination
                      current={worksPage.value}
                      total={worksTotal.value}
                      pageSize={pageSize.value}
                      pageSizeOptions={PAGE_SIZE_OPTIONS}
                      showSizeChanger
                      showQuickJumper
                      showLessItems
                      onChange={handlePageChange}
                    />
                  </div>
                )}
              </>
            )}
          </Spin>
        </main>
      </div>
    );
  },
});
