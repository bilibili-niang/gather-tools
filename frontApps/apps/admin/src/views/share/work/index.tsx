/**
 * 作品详情页
 * 路由：/share/work/:key
 * 职责：一部影片的全部网盘资源聚合、版本选中、资源明细、演职员与相关资源展示
 * 子组件：WorkHeaderCard、CastCrewSection、VersionGrid、ResourceDetailCard、RelatedResources
 * 数据源：作品版本、条目版本、分享详情、访问上报等分享域接口
 *
 * 交互（0924 用户需求两轮迭代）：首页一影片一卡点进本页；「全部版本」卡片为**选中式**——
 * 点击选中（高亮）而非跳转，选中后在下方展示该资源明细（平台/覆盖季/体积/提取码/打开链接）
 * 与资源文件树（点选时懒加载，避免版本列表一次性背全部树）。
 * :key 兼容影片键（新 e: 4 段如 e:tmdb:tv:1396 / 旧 e: 3 段 / t: 3 段，首页卡主形态）
 * / 条目 id / 完整组键（新 e: 5 段 / 旧 e: 4 段）/ 旧 tmdbId 深链
 * 0925：管理员登录时明细卡内挂 ShareResourceActions 操作组——选中资源经管理端详情接口
 * 拉全量记录（C 端版本行缺 status/tags，标签编辑会静默清空；管理端接口下架态仍可访问）
 * 本页拆分（纯移动不改逻辑）：展示区块迁至 components/{WorkHeaderCard,VersionGrid,ResourceDetailCard}，
 * 纯函数迁至 workUtils.ts；状态编排（路由解析/数据拉取/SEO/懒加载缓存/竞态序号/播放链路/刷新语义）
 * 全部保留在本文件。
 */
import { computed, defineAsyncComponent, defineComponent, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from "vue-router";
import { Button, Empty } from "@pkg/ui";
import { isPlayableVideoNode, useContextMenu, usePermissionStore, type FileTreeNode } from "@pkg/core";
import { useModalHost } from "@/composables/useModalHost";
import { useSeoMeta } from "@/composables/useSeoMeta";
import { useQuarkPlay } from "../useQuarkPlay";
import { useJsonLd } from "../useJsonLd";
import { toContentWork } from "../contentWork";
import {
  getWorkVersions,
  getItemVersions,
  getShareDetail,
  adminGetShareDetail,
  adminGetItemVersions,
  reportShareView,
  type ItemVersions,
  type ItemVersionsAdmin,
  type WorkVersions,
  type ShareItem,
} from "@/api/share";
import { tmdbImageUrl, bridgeT } from "@pkg/utils";
import LandingHeader from "@/components/landing/LandingHeader";
const QuarkSaveModal = defineAsyncComponent(() => import("./components/QuarkSaveModal"));
import { SHARE_HOME_LIST_SNAPSHOT_KEY } from "@/views/share/home";
import { useSeenResources } from "@/composables/useSeenResources";
import type { ContentWork } from "@/views/share/components/ContentList";
import type { RouteMeta } from "@/router/routeMeta";
import WorkHeaderCard from "./components/WorkHeaderCard";
import CastCrewSection from "./components/CastCrewSection";
import VersionGrid from "./components/VersionGrid";
import WorkTmdbRematchModal from "@/components/WorkTmdbRematchModal";
import { SHARE_MODAL_WIDTH } from "@/constants/share";
import ResourceDetailCard from "./components/ResourceDetailCard";
import RelatedResources from "@/views/share/components/RelatedResources";
import "./index.scss";

export const routeMeta: RouteMeta = {
  title: "作品详情",
  hideInMenu: true,
  requiresAuth: false,
  purePage: true,
};

export default defineComponent({
  name: "ShareWork",
  setup() {
    // ---- 组合式 API / 路由身份解析（key 可为 workId 或历史 shareId）----
    const { t } = useI18n();
    const route = useRoute();
    const router = useRouter();
    // item 化规范化后 :key 四轨——影片键（新 e: 4 段 e:tmdb:tv:1396 / 旧 e: 3 段 / t: 3 段，
    // 首页卡主形态）/ 条目 id（32hex）/ 完整组键（新 e: 5 段 / 旧 e: 4 段）/ 纯数字旧 tmdbId 深链。
    // 前三轨共用 getItemVersions（后端归一到影片键），URL 编码由 getItemVersions 内部承担，勿二次编码
    const routeKey = computed(() => String(route.params.key ?? ''));
    type RouteKeyTarget =
      | { kind: "itemId"; key: string }
      | { kind: "groupKey"; key: string }
      | { kind: "legacyTmdbId"; tmdbId: number }
      | { kind: "unknown" };
    const routeKeyTarget = computed<RouteKeyTarget>(() => {
      const key = routeKey.value;
      if (!key) return { kind: "unknown" };
      if (/^\d+$/.test(key)) return { kind: "legacyTmdbId", tmdbId: Number(key) };
      if (/^[0-9a-f]{32}$/i.test(key)) return { kind: "itemId", key };
      return { kind: "groupKey", key };
    });
    const loading = ref(true);
    const notFound = ref(false);
    const work = ref<(WorkVersions & { overview?: string | null }) | ItemVersions | ItemVersionsAdmin | null>(null);
    const { has: isSeen } = useSeenResources();
    const permissionStore = usePermissionStore();
    const modalHost = useModalHost();

    // 管理员走管理端口径版本列表（下架/无树成员可见、版本行带 status），离线卡在网格内可见可管理；
    // legacyTmdbId 深链无管理端镜像，维持公开口径（选中资源的操作组走管理端详情兜底，不受影响）。
    // silent（管理员操作后刷新）：失败保留现数据不翻 404，加载态不闪烁
    // ---- 作品加载：按路由 key 拉版本列表（含已浏览标记 / 权限判定）----
    const loadWork = async (opts?: { silent?: boolean }) => {
      if (!opts?.silent) {
        loading.value = true;
        notFound.value = false;
      }
      try {
        const target = routeKeyTarget.value;
        const res =
          target.kind === "legacyTmdbId"
            ? await getWorkVersions(target.tmdbId)
            : target.kind === "unknown"
              ? null
              : permissionStore.isAdmin
                ? await adminGetItemVersions(target.key)
                : await getItemVersions(target.key);
        if (res?.isSuccess() && res.getData()) {
          work.value = res.getData();
          notFound.value = !work.value?.versions?.length;
        } else if (!opts?.silent) {
          notFound.value = true;
        }
      } finally {
        loading.value = false;
      }
    };

    // SEO 深化（2026-10-09）：作品页动态 meta——title/overview/poster 随作品数据响应式更新；
    // tmdbTitle 仅影片键口径（WorkVersions）携带，title 为 item 化口径（ItemVersions 系）字段
    useSeoMeta(() => {
      const val = work.value
      if (!val) return { title: t('seo.sharePublicTitle'), description: t('seo.sharePublicDescription') }
      const title = ("tmdbTitle" in val ? val.tmdbTitle : val.title) || t('seo.sharePublicTitle')
      const desc = String(val.overview || '').slice(0, 160)
      return {
        title: t('seo.shareWorkTitle', { title }),
        description: desc || t('seo.shareWorkDescription', { title }),
        image: val.posterPath ? tmdbImageUrl(val.posterPath) : undefined,
        // 规范 URL 用作品不可变身份 workId（2026-12-10）；回退当前路由 key
        url: ('canonicalUrl' in val && val.canonicalUrl)
          ? val.canonicalUrl
          : `/share/work/${route.params.key as string}`,
        type: 'website',
        siteName: t('seo.siteName')
      }
    })

    // SEO 深化（2026-10-09）：作品页 JSON-LD 结构化数据（聚合 aggregateRating 口径，
    // 注入/清理机制见 useJsonLd）；kind 仅 item 化口径（ItemVersions 系）携带，
    // 影片键口径（WorkVersions）无 kind 落 Movie
    useJsonLd({
      source: work,
      elementId: "seo-jsonld-share-work",
      build: (val) => {
        if (!val) return null;
        const kind = "kind" in val ? val.kind : undefined;
        const name = "tmdbTitle" in val ? val.tmdbTitle : val.title;
        return {
          "@context": "https://schema.org",
          "@type": kind === "game" ? "VideoGame" : kind === "tv" ? "TVSeries" : "Movie",
          name,
          description: val.overview || undefined,
          image: val.posterPath ? tmdbImageUrl(val.posterPath) : undefined,
          ...(val.rating
            ? { aggregateRating: { "@type": "AggregateRating", ratingValue: val.rating, bestRating: 10 } }
            : {}),
        };
      },
    });

    onMounted(() => {
      void loadWork();
    });

    watch(routeKey, () => {
      void loadWork();
    });

    // 选中式版本卡（0924）：点击选中而非跳转，默认选第一个（内容体积最大）；下方展示明细 + 文件树
    // ---- 选中版本派生：当前版本 / 关联影视信息 / 文件树（预取 + 请求序号防竞态）----
    const selectedId = ref("");
    const selectedVersion = computed(
      () =>
        work.value?.versions?.find((v) => v.id === selectedId.value) ??
        work.value?.versions?.[0] ??
        null,
    );
    // 相关资源入参（2026-12-15）：从三种 work 口径里收窄出 genres/workId。
    // legacyTmdbId 深链走 getWorkVersions（WorkVersions 无 workId），排除自身退化为不排除（其卡片均有 workId，不误伤）。
    const relatedMeta = computed(() => {
      const val = work.value;
      if (!val) return { genres: [] as string[], excludeId: "" };
      return {
        genres: (val.genres ?? []).filter(Boolean),
        excludeId: "workId" in val ? val.workId : "",
      };
    });
    const selectedTree = ref<any>(null);
    const selectedTruncated = ref(false);
    const selectedWorks = ref<ContentWork[]>([]);
    const treeLoading = ref(false);
    // 选中资源的管理端完整记录（0925 管理员操作组）：C 端版本行没有 status/tags/manualMatch，
    // 缺了会让操作组下架后不翻转、标签编辑器静默清空已有标签——管理员选中时经管理端详情补齐
    const selectedAdminDetail = ref<ShareItem | null>(null);

    const selectVersion = (id: string) => {
      selectedId.value = id;
    };

    // 选中资源懒加载：非管理员走公开详情接口只取文件树；管理员走管理端详情接口
    // （树 + 管理字段一次拿全，且下架/离线态仍可访问，公开接口会 404）
    let selectReqSeq = 0;
    // 详情预取（2026-10-13 链路优化）：CF Tunnel 公网单程 1~2s，把请求提前到 hover/按下动作；
    // 缓存 Promise 本身，loadSelected 真正调用时复用同一请求（selectReqSeq 仍防切换竞态）
    const detailPrefetch = new Map<string, Promise<any>>();
    // 管理员操作（下架/刮削/标签等）会让缓存的详情失效，操作后必须清掉再重拉
    const invalidateDetailCache = (shareId?: string) => {
      if (shareId) detailPrefetch.delete(shareId);
      else detailPrefetch.clear();
    };
    const prefetchDetail = (shareId: string) => {
      if (detailPrefetch.has(shareId)) return detailPrefetch.get(shareId)!;
      const p = (permissionStore.isAdmin ? adminGetShareDetail(shareId) : getShareDetail(shareId))
        .then((res: any) => (res?.isSuccess() ? res.getData() : null));
      detailPrefetch.set(shareId, p);
      return p;
    };
    const loadSelected = async (shareId: string) => {
      const seq = ++selectReqSeq;
      treeLoading.value = true;
      selectedTree.value = null;
      selectedAdminDetail.value = null;
      try {
        // 复用预取（无预取时此处发起请求，行为同旧）
        const detail = await prefetchDetail(shareId) as ShareItem | null;
        if (seq !== selectReqSeq) return;
        selectedAdminDetail.value = permissionStore.isAdmin ? detail : null;
        selectedTree.value = detail?.fileTree?.tree ?? null;
        selectedTruncated.value = Boolean(detail?.fileTree?.truncated);
        // 匹配条目（works 叠加树的数据源）：shareItems 优先（item 化边含证据路径），worksFilms 兜底同详情页口径
        const items = detail?.shareItems?.length ? detail.shareItems : (detail?.worksFilms ?? []);
        selectedWorks.value = items.map(toContentWork);
      } finally {
        if (seq === selectReqSeq) treeLoading.value = false;
      }
    };

    // 浏览计数（2026-10-11 方案2）：C 端作品页显式上报，每资源每次进页只计一次——
    // 自动选中首版本与手动点选都算浏览，切回已计资源不重复计；管理员浏览不计数
    // （与 adminDetail「后台不增加浏览量」口径一致）。计数失败静默，不打扰浏览
    const countedShareIds = new Set<string>();
    const reportViewOnce = (shareId: string) => {
      if (permissionStore.isAdmin || countedShareIds.has(shareId)) return;
      countedShareIds.add(shareId);
      void reportShareView(shareId).catch(() => {});
    };

    watch(
      () => selectedVersion.value?.id ?? "",
      (id) => {
        if (!id) return;
        void loadSelected(id);
        reportViewOnce(id);
      },
      { immediate: true },
    );

    // 文件树在线播放（夸克 cookie 链路）：与详情页共用 composable
    // ---- 在线播放：首集/指定文件播放 + 地址预取（复用 useQuarkPlay）----
    const { openPlayModal, prefetchPlayUrl } = useQuarkPlay();
    // work 联合口径安全取 title：仅 item 化口径（ItemVersions 系）携带 title，
    // 影片键口径（WorkVersions）无该字段（运行时 undefined → null，回落 record.title）
    const workItemTitle = computed<string | null>(() => {
      const val = work.value;
      return val && "title" in val ? val.title : null;
    });
    const handlePlayFile = (node: { fid: string | null; name: string }) => {
      const record = selectedRecord.value;
      if (!record) return;
      void openPlayModal(record.id, { fid: node.fid, name: node.name }, {
        videoTitle: workItemTitle.value || record.title,
        posterPath: record.posterPath ?? work.value?.posterPath ?? null,
        platform: record.platform,
      });
    };
    // 播放地址预取（2026-10-17 方案B）：hover/按下播放钮提前发起 play-url（10~20s 全链路前置）
    const handlePlayPrefetch = (node: { fid: string | null; name: string }) => {
      const record = selectedRecord.value;
      if (!record || !node.fid) return;
      prefetchPlayUrl(record.id, node.fid);
    };

    // 明细卡「在线播放」：树中第一个可播视频（QUARK + 有 fid + 视频扩展名，与行内播放钮同判定）
    const firstPlayable = computed<FileTreeNode | null>(() => {
      const platform = selectedRecord.value?.platform ?? null;
      if (!platform || !selectedTree.value) return null;
      const walk = (node: FileTreeNode): FileTreeNode | null => {
        if (isPlayableVideoNode(node, platform)) return node;
        for (const child of node.children ?? []) {
          const hit = walk(child);
          if (hit) return hit;
        }
        return null;
      };
      return walk(selectedTree.value);
    });
    const handlePlayFirst = () => {
      const node = firstPlayable.value;
      const record = selectedRecord.value;
      if (!node?.fid || !record) return;
      void openPlayModal(record.id, { fid: node.fid, name: node.name }, {
        videoTitle: workItemTitle.value || record.title,
        posterPath: record.posterPath ?? work.value?.posterPath ?? null,
        platform: record.platform,
      });
    };

    // 明细卡展示记录：管理端详情字段（status/extractCode/url/linkStatus/tags）覆盖版本行同名字段；
    // 版本行聚合字段（totalSize/fileCount/coveredSeasons）管理端不返回，原样保留
    const selectedRecord = computed<ShareItem | null>(() => {
      const version = selectedVersion.value;
      if (!version) return null;
      // 管理端详情为完整 ShareItem，spread 后（VersionRow & ShareItem）天然满足 ShareItem 形状
      if (selectedAdminDetail.value) return { ...version, ...selectedAdminDetail.value };
      // C 端版本行（WorkVersion 系）仅携带展示子集，与 ShareItem 无赋值兼容（缺 userId/url/status
      // 等管理必填，单重断言 TS2352 实测确认），下游 record props 为 ShareItem 口径——唯一类型边界
      return version as unknown as ShareItem;
    });

    // 硬删除成功：失效首页列表快照（防快照恢复出死链卡片）并静默重拉版本列表——
    // 选中版本已被物理删除，refreshSelected 会打 404；重拉后选中自动落回首个版本
    const handlePurged = () => {
      sessionStorage.removeItem(SHARE_HOME_LIST_SNAPSHOT_KEY);
      invalidateDetailCache(selectedVersion.value?.id);
      void loadWork({ silent: true });
    };

    // 保存到网盘（2026-10-14 夸克资源管理员转存）：弹窗内勾选文件树节点 + 选目标文件夹，
    // 最近使用的目标文件夹存浏览器（最多 5 个，弹窗组件内自管理）
    const openQuarkSave = () => {
      const record = selectedRecord.value;
      if (!record) return;
      modalHost.open({
        title: t("sharePublic.work.saveModalTitle"),
        width: 860,
        content: (close) => <QuarkSaveModal record={record} onClose={close} />
      });
    };

    // 硬刷新竞态：initPermission 异步返回前 loadWork 可能已按 C 端口径拉取——
    // 下架卡被过滤、详情缺管理字段。admin 身份就绪后按管理端口径重拉一次
    watch(
      () => permissionStore.isLoaded && permissionStore.isAdmin,
      (adminReady) => {
        if (!adminReady || !work.value) return;
        invalidateDetailCache();
        void loadWork({ silent: true });
        const id = selectedVersion.value?.id;
        if (id) void loadSelected(id);
      }
    );

    // 管理员操作后的刷新（skill 刷新语义）：管理端详情优先更新选中明细，随后静默重拉
    // 管理端口径版本列表（下架卡仍留在网格，仅徽章/降透明度变化，选中不跳走）；
    // 详情拉取失败（已删除等）回退重拉列表，选中自动落回首个在线版本
    // ---- 明细操作：刷新选中资源 / 重匹配 TMDB（右键菜单 + 弹窗）----
    const refreshSelected = async () => {
      const id = selectedVersion.value?.id;
      if (!id) return;
      invalidateDetailCache(id);
      if (permissionStore.isAdmin) {
        const res = await adminGetShareDetail(id);
        const fresh = res?.isSuccess() ? res.getData() : null;
        if (fresh) {
          selectedAdminDetail.value = fresh;
          selectedTree.value = fresh.fileTree?.tree ?? null;
          selectedWorks.value = (fresh.shareItems?.length
            ? fresh.shareItems
            : (fresh.worksFilms ?? [])
          ).map(toContentWork);
          await loadWork({ silent: true });
          return;
        }
        // 管理端拉取失败（已删除）走下方回退
      }
      await loadWork();
    };

    // 作品页右键重匹配（P2，对齐首页作品卡）：管理员可见，入口在作品头部卡。
    // 弹窗只消费 title/shareId/groupKey 三字段，其余 ShareItemCard 字段是首页卡片展示用，
    // 此处构造最小形状并以类型断言收口；写回目标取当前选中资源的 share.id。
    const openRematchModal = () => {
      const shareId = selectedVersion.value?.id;
      const val = work.value;
      if (!shareId || !val) return;
      const rematchWork = {
        title: ("tmdbTitle" in val ? val.tmdbTitle : val.title) || "",
        shareId,
        groupKey: routeKey.value,
      } as unknown as import("@/api/share").ShareItemCard;
      modalHost.open({
        title: t("shareAdmin.actions.rematchTmdb"),
        // 单列三步表单用重匹配窄栏宽度（12-09 修复：此前误用 92vw 手动匹配宽度拉满全屏）
        width: SHARE_MODAL_WIDTH.WORK_REMATCH,
        centered: true,
        content: (close) => (
          <WorkTmdbRematchModal
            work={rematchWork}
            onSuccess={() => {
              // 作品身份 workId 恒定（2026-12-10）：重绑不改 URL，只清快照并重拉本页
              // （旧 t: 键 replace 逻辑已移除——身份与匹配状态解耦后不再需要）
              // 清首页列表快照并静默重拉本页，避免快照恢复出未更新的旧卡
              sessionStorage.removeItem(SHARE_HOME_LIST_SNAPSHOT_KEY);
              void refreshSelected();
              close();
            }}
            onClose={close}
          />
        ),
      });
    };

    // 右键菜单：与首页作品卡同款，桌面右键 / 触屏长按 / 键盘 Shift+F10 共用一个入口；
    // 无权限时连 preventDefault 都不做，保留浏览器原生菜单。
    const showRematchMenu = (x: number, y: number, source?: MouseEvent) => {
      if (!permissionStore.hasPermission("share:manage")) return;
      useContextMenu(
        {
          pageX: x,
          pageY: y,
          stopPropagation: () => source?.stopPropagation(),
          preventDefault: () => source?.preventDefault(),
        } as MouseEvent,
        {
          list: [
            {
              key: "rematch-tmdb",
              title: t("shareAdmin.actions.rematchTmdb"),
              iconfont: "link",
              handler: () => openRematchModal(),
            },
          ],
        },
      );
    };

    // ---- 渲染辅助 / 主渲染 ----
    const goBack = () => {
      if (window.history.length > 1) router.back();
      else void router.push("/share/home");
    };

    return () => {
      // 骨架屏：与真实布局同构（返回条 / 标题 / 头部卡 / 版本网格），不用孤零零 Spin
      if (loading.value) {
        return (
          <div class="share-work">
            <LandingHeader />
            <main class="share-work__main">
              <div class="share-work__skeleton" aria-hidden="true">
                <div class="share-work__skeleton-bar share-work__skeleton-bar--back" />
                <div class="share-work__skeleton-bar share-work__skeleton-bar--title" />
                <div class="share-work__skeleton-card" />
                <div class="share-work__skeleton-card" />
              </div>
            </main>
          </div>
        );
      }

      if (notFound.value || !work.value) {
        return (
          <div class="share-work">
            <LandingHeader />
            {/* 空态容器负责整页居中；Empty 根上不能套 flex（会把插画/文案/按钮拆成横排） */}
            <div class="share-work__empty">
              <Empty description={t("sharePublic.work.notFound")}>
                <Button type="primary" onClick={() => void router.push("/share/home")}>
                  {bridgeT("sharePublic.detail.backHome")}
                </Button>
              </Empty>
            </div>
          </div>
        );
      }

      return (
        <div class="share-work">
          <LandingHeader />
          <main class="share-work__main">
            <div
              class="share-work__rematch-anchor"
              tabindex={0}
              onContextmenu={(e: MouseEvent) => showRematchMenu(e.pageX, e.pageY, e)}
              onKeydown={(e: KeyboardEvent) => {
                if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  showRematchMenu(rect.left + window.scrollX, rect.bottom + window.scrollY);
                }
              }}
            >
              <WorkHeaderCard work={work.value} onBack={goBack} />
            </div>
            {/* 演职员（2026-12-10）：接口副信息 credits；无数据时组件内部整块不渲染 */}
            <CastCrewSection credits={work.value?.credits ?? null} />
            <VersionGrid
              versions={work.value.versions}
              selectedId={selectedVersion.value?.id ?? ""}
              isSeen={isSeen}
              onSelect={selectVersion}
              onPrefetch={prefetchDetail}
            />
            {/* 选中资源明细（0924）：影片在该资源内的信息 + 资源文件树；0925 管理员操作组挂在明细与文件树之间 */}
            {selectedVersion.value && (
              <ResourceDetailCard
                record={selectedRecord.value}
                isAdmin={permissionStore.isAdmin}
                firstPlayable={firstPlayable.value}
                treeLoading={treeLoading.value}
                tree={selectedTree.value}
                works={selectedWorks.value}
                treeTruncated={selectedTruncated.value}
                storedFileCount={selectedVersion.value.fileCount ?? null}
                onPlayFile={handlePlayFile}
                onPlayPrefetch={handlePlayPrefetch}
                onPlayFirst={handlePlayFirst}
                onRefresh={refreshSelected}
                onPurged={handlePurged}
                onQuarkSave={openQuarkSave}
              />
            )}

            {/* 相关资源（2026-12-15 改为按作品类别推荐）：用作品归一后的 genres 查同类别作品卡，
                替代此前「以选中版本 shareId 拉同网盘标签资源」的错误维度；排除当前作品自身 */}
            <RelatedResources
              genres={relatedMeta.value.genres}
              excludeId={relatedMeta.value.excludeId}
            />
          </main>
        </div>
      );
    };
  },
});
