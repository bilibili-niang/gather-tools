/**
 * 分享详情页
 * 路由：/share/detail/:id
 * 职责：单条网盘资源详情展示、访问入口、举报入口与管理员操作
 * 子组件：MediaMetaCard、MediaPosterCard、ResourceAccessCard、ShareReportModal、ContentList、RelatedResources
 * 数据源：分享详情、访问上报等分享域接口
 */
import { computed, defineAsyncComponent, defineComponent, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { Button, Empty, Icon, message } from "@pkg/ui";
import { tmdbImageUrl, writeClipboard } from "@pkg/utils";
import { usePermissionStore, useModal } from "@pkg/core";
import { useRoute, useRouter } from "vue-router";
import { useShareStore } from "@/store/share";
import { adminGetShareDetail, reportShareView } from "@/api/share";
import LandingHeader from "@/components/landing/LandingHeader";
// 管理员操作组异步加载：仅 admin 渲染，C 端访客不背这份组件图（与作品页同口径）
const ShareResourceActions = defineAsyncComponent(() => import("@/components/ShareResourceActions"));
import MediaMetaCard from "./components/MediaMetaCard";
import MediaPosterCard from "./components/MediaPosterCard";
import ResourceAccessCard from "./components/ResourceAccessCard";
import ShareReportModal from "./components/ShareReportModal";
import KindBadge from "./components/KindBadge";
import ContentList from "../components/ContentList";
import RelatedResources from "../components/RelatedResources";
import { useQuarkPlay } from "../useQuarkPlay";
import { useJsonLd } from "../useJsonLd";
import { toContentWork } from "../contentWork";
import type { RouteMeta } from "@/router/routeMeta";
import {
  formatDateTime,
  getLinkFreshness,
  mediaTypeMatchesKind,
  resolveResourceKind,
} from "./utils";
import { LINK_STATUS, LINK_STATUS_LABEL, PLATFORM_LABELS, SHARE_STATUS, platformText, linkStatusText } from "@/constants/share";
import { SHARE_HOME_LIST_SNAPSHOT_KEY } from "@/views/share/home";
import { platformIconFor } from "@/constants/platformIcons";
import { useSeenResources } from "@/composables/useSeenResources";
import { useSeoMeta } from "@/composables/useSeoMeta";
import { useAuthStore } from "@/store/auth";
import "./index.scss";

export const routeMeta: RouteMeta = {
  title: "分享详情",
  hideInMenu: true,
  requiresAuth: false,
  purePage: true,
};

export default defineComponent({
  name: "ShareDetail",
  setup() {
    // ---- 组合式 API / 路由与 store（shareId 驱动详情加载）----
    const { t } = useI18n();
    const route = useRoute();
    const router = useRouter();
    const store = useShareStore();
    const { markSeen } = useSeenResources();
    const shareId = computed(() => route.params.id as string);
    const loading = ref(true);
    const notFound = ref(false);
    const detail = computed(() => store.detail);

    // 读路径按角色分流（无回退）：admin 走管理端详情接口（paranoid 关闭，任意状态可见，
    // 下架/软删不 404）；普通用户走 C 端接口，拿不到即「不存在或已下架」。
    // C 端路由（requiresAuth=false）不走鉴权守卫的角色初始化，分流前先确保角色已加载
    const permissionStore = usePermissionStore();
    const authStore = useAuthStore();
    // ---- 详情加载：按 shareId 拉详情（含 404 / 加载态收口）----
    const loadDetail = async () => {
      loading.value = true;
      notFound.value = false;
      store.detail = null;
      try {
        if (authStore.isLogin && !permissionStore.isLoaded) {
          await authStore.initPermission();
        }
        if (permissionStore.isAdmin) {
          const res = await adminGetShareDetail(shareId.value);
          store.detail = res?.isSuccess() ? res.getData() : null;
        } else {
          // 浏览计数显式上报（2026-10-11）：detail 读接口已不隐式 +1，C 端每次进详情页计一次；失败静默
          void reportShareView(shareId.value).catch(() => {});
          await store.fetchDetail(shareId.value);
        }
        notFound.value = !store.detail;
      } catch {
        notFound.value = true;
      } finally {
        loading.value = false;
      }
    };

    // 硬删除成功：先失效首页列表快照（快照里还有已删卡片，恢复会出死链），再回资源广场
    const handlePurged = () => {
      sessionStorage.removeItem(SHARE_HOME_LIST_SNAPSHOT_KEY);
      router.push("/share/home");
    };

    onMounted(() => {
      // FR-3b 已读标记：进入详情页 mount 即记入本地已读集合（v1 语义，见需求 §5.3）
      if (shareId.value) markSeen(shareId.value)
      loadDetail();
    });

    // SEO 深化（2026-10-09）：详情页动态 meta——title/description/og 随详情数据响应式更新；
    // 数据源 tmdbMeta（title/overview/posterPath），无富化时回落 share.title
    useSeoMeta(() => {
      const val = detail.value
      if (!val) return { title: t('seo.sharePublicTitle'), description: t('seo.sharePublicDescription') }
      const meta = val.tmdbMeta
      // 2026-12-04：displayTitle 后端已处理 mismatch 错绑，SEO 优先用它（短剧不再裸显原始命名）
      const title = val.displayTitle || meta?.title || val.title || t('seo.sharePublicTitle')
      // Share 行无 description 字段（原 val.description 恒 undefined，回落链等价移除）
      const desc = String(meta?.overview || val.displayTitle || val.title || '').slice(0, 160)
      return {
        title: t('seo.shareDetailTitle', { title }),
        description: desc || t('seo.shareDetailDescription', { title }),
        image: meta?.posterPath ? tmdbImageUrl(meta.posterPath) : undefined,
        url: `/share/detail/${shareId.value}`,
        type: 'website',
        siteName: t('seo.siteName')
      }
    })

    // R10 SEO：详情注入 JSON-LD 结构化数据（爬虫执行 JS 后读取；name/description 取 tmdbMeta，
    // 按 mediaType 推导 @type，注入/清理机制见 useJsonLd）
    useJsonLd({
      source: detail,
      elementId: "seo-jsonld-share-detail",
      build: (val) => {
        const meta = val?.tmdbMeta;
        if (!meta?.title) return null;
        return {
          "@context": "https://schema.org",
          "@type": meta.mediaType === "game" ? "VideoGame" : meta.mediaType === "tv" ? "TVSeries" : "Movie",
          name: meta.title,
          alternateName: meta.originalTitle || undefined,
          description: meta.overview || undefined,
          image: meta.posterPath ? tmdbImageUrl(meta.posterPath) : undefined,
          datePublished: meta.releaseDate || undefined,
        };
      },
    });
    watch(shareId, (val) => {
      if (val) markSeen(val)
      loadDetail();
    });

    // 成功只给按钮内联反馈（ResourceAccessCard 内部），失败才全局提示
    // ---- 交互：复制链接 / 打开网盘 / 侵权投诉弹窗 ----
    const copyText = async (value: string): Promise<boolean> => {
      const ok = await writeClipboard(value);
      if (!ok) message.error(t("sharePublic.detail.copyFail"));
      return ok;
    };

    const handleOpenUrl = (url: string) => {
      window.open(url, "_blank", "noopener,noreferrer");
    };

    // 侵权投诉弹窗（useModal 命令式，§17.10 惯例）
    let reportModal: { close?: () => void } | null = null;
    const openReportModal = () => {
      reportModal = useModal({
        title: t("sharePublic.card.access.report"),
        width: 520,
        content: () => (
          <ShareReportModal
            shareId={shareId.value}
            shareTitle={store.detail?.displayTitle || store.detail?.title || ""}
            onClose={() => reportModal?.close?.()}
          />
        ),
        actions: () => null,
      });
    };

    // 播放历史续看横幅（2026-10-19）：历史页点入带 fid/t/fn query——
    // 顶部独立横幅展示上次进度，「继续播放」以该 fid 拉起播放器（进度恢复走弹窗内 getPlayProgress）
    // ---- 续播：从 query 读 fid/进度 → 展示「继续观看」条 ----
    const resumeFid = computed(() => (route.query.fid as string) || "");
    const resumePosition = computed(() => Number(route.query.t) || 0);
    const resumeName = computed(() => {
      const raw = route.query.fn as string | undefined;
      return raw ? decodeURIComponent(raw) : "";
    });
    const fmtClock = (sec: number) => {
      const h = Math.floor(sec / 3600);
      const m = Math.floor((sec % 3600) / 60);
      const ss = Math.floor(sec % 60);
      const mmss = `${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}`;
      return h > 0 ? `${h}:${mmss}` : mmss;
    };
    const handleResume = () => {
      if (!resumeFid.value) return;
      handlePlayFile({ fid: resumeFid.value, name: resumeName.value || t("sharePublic.detail.resumePlay") });
    };

    // 文件树在线播放（夸克 cookie 链路）：与作品页共用 composable
    // ---- 在线播放：指定文件 / 续播入口（复用 useQuarkPlay）----
    const { openPlayModal, prefetchPlayUrl } = useQuarkPlay();
    const handlePlayFile = (item: { fid: string | null; name: string }) => {
      const share = detail.value;
      openPlayModal(shareId.value, item, {
        videoTitle: share?.displayTitle || share?.tmdbMeta?.title || share?.title,
        posterPath: share?.tmdbMeta?.posterPath ?? null,
        platform: share?.platform,
      });
    };
    // 播放地址预取（2026-10-17 方案B）：hover/按下播放钮提前发起 play-url（10~20s 全链路前置）
    const handlePlayPrefetch = (item: { fid: string | null; name: string }) => {
      if (item.fid) prefetchPlayUrl(shareId.value, item.fid);
    };

    return () => {
      if (loading.value) {
        return (
          <div class="share-detail share-detail--pure">
            <LandingHeader />
            <main class="share-detail__main">
              <div class="share-detail__skeleton" aria-hidden="true">
                <div class="share-detail__skeleton-bar share-detail__skeleton-bar--back" />
                <div class="share-detail__skeleton-bar share-detail__skeleton-bar--title" />
                <div class="share-detail__skeleton-bar share-detail__skeleton-bar--meta" />
                <div class="share-detail__skeleton-card" />
                <div class="share-detail__skeleton-top">
                  <div class="share-detail__skeleton-card share-detail__skeleton-card--media" />
                  <div class="share-detail__skeleton-card share-detail__skeleton-card--info" />
                </div>
                <div class="share-detail__skeleton-card share-detail__skeleton-card--archive" />
                <div class="share-detail__skeleton-card share-detail__skeleton-card--tree" />
              </div>            </main>
          </div>
        );
      }

      if (notFound.value || !detail.value) {
        return (
          <div class="share-detail share-detail--pure">
            <LandingHeader />
            {/* 空态容器负责整页居中；Empty 根上不能套 flex（会把插画/文案/按钮拆成横排） */}
            <div class="share-detail__loading">
              <Empty description={t("sharePublic.detail.emptyNotFound")}>
                <Button type="primary" onClick={() => router.push("/share/home")}>
                  {t("sharePublic.detail.backHome")}
                </Button>
              </Empty>
            </div>
          </div>
        );
      }

      const share = detail.value;
      const freshness = getLinkFreshness(share.linkCheckedAt);
      const tree = share.fileTree?.tree || null;
      const platformLabel = platformText(share.platform, t);
      const platformIcon = platformIconFor(share.platform);
      const statusLabel = linkStatusText(share.linkStatus, t);
      const statusLevel = LINK_STATUS_LABEL[share.linkStatus]
        ? share.linkStatus
        : LINK_STATUS.UNCHECKED;
      // 资源类型：徽章 + 整页点缀色（data-kind）；命中的标签不再重复出现在 chips 里
      const kindInfo = resolveResourceKind(share);

      return (
        <div
          class="share-detail share-detail--pure"
          data-kind={kindInfo.kind ?? undefined}
        >
          <LandingHeader />
          <main class="share-detail__main">
            {(share.deletedAt || share.status !== SHARE_STATUS.ONLINE) && (
              <div class="share-detail__admin-notice">
                {share.deletedAt
                  ? t("sharePublic.detail.adminOnlyDeleted")
                  : t("sharePublic.detail.adminOnlyOffline")}
              </div>
            )}
            <header class="share-detail__header">
              <Button class="share-detail__back" onClick={() => router.back()}>
                <Icon name="back" />
                {t("sharePublic.detail.backHome")}
              </Button>
              <h1 class="share-detail__title">{share.displayTitle || share.title}</h1>
              <div class="share-detail__tags">
                {kindInfo.kind && <KindBadge kind={kindInfo.kind} />}
                {(share.tags ?? [])
                  .filter((tag) => tag.id !== kindInfo.tag?.id)
                  .map((tag) => (
                    <span key={tag.id} class="share-detail__tag">
                      {tag.name}
                    </span>
                  ))}
              </div>
              <div class="share-detail__meta-row">
                <span class="share-detail__platform" title={platformLabel}>
                  {platformIcon && (
                    <img
                      class="share-detail__platform-icon"
                      src={platformIcon}
                      alt={platformLabel}
                    />
                  )}
                  <span>{platformLabel}</span>
                </span>
                <span
                  class={[
                    "share-detail__status",
                    `share-detail__status--${statusLevel}`,
                  ]}
                >
                  <span class="share-detail__status-dot" aria-hidden="true" />
                  {statusLabel}
                </span>
                <span
                  class={[
                    "share-detail__freshness",
                    `share-detail__freshness--${freshness.level}`,
                  ]}
                >
                  {freshness.label}
                </span>
                <span class="share-detail__checked-at">
                  {t("sharePublic.detail.lastChecked", { time: formatDateTime(share.linkCheckedAt) })}
                </span>
              </div>
            </header>

            {resumeFid.value && authStore.isLogin && (
              <div class="share-detail__resume-banner">
                <span class="share-detail__resume-icon" aria-hidden="true">
                  ▶
                </span>
                <span class="share-detail__resume-text">
                  {t("sharePublic.detail.lastResume")}
                  {resumeName.value && (
                    <span class="share-detail__resume-file" title={resumeName.value}>
                      {resumeName.value}
                    </span>
                  )}
                  {resumePosition.value > 0 && (
                    <span class="share-detail__resume-clock">{fmtClock(resumePosition.value)}</span>
                  )}
                </span>
                <Button type="primary" size="small" onClick={handleResume}>
                  {t("sharePublic.detail.resumePlay")}
                </Button>
              </div>
            )}

            <ResourceAccessCard
              share={share}
              onCopy={copyText}
              onOpen={handleOpenUrl}
              onReport={openReportModal}
            />

            {permissionStore.hasPermission('share:manage') && (
              <div class="share-detail__admin-bar">
                <ShareResourceActions
                  record={share}
                  onChanged={loadDetail}
                  enableHardDelete
                  onPurged={handlePurged}
                />
              </div>
            )}

            <section class="share-detail__layout">
              <div class="share-detail__top-row">
                <MediaPosterCard tmdbMeta={share.tmdbMeta} />

                {/* 元数据 + 收录详情合并为一个信息卡（两段虚线分隔，2026-09-19 布局合并） */}
                <section class="share-detail__info-card">
                  <section class="share-detail__info-section">
                    <MediaMetaCard
                      tmdbMeta={share.tmdbMeta}
                      hideMediaTypeTag={mediaTypeMatchesKind(
                        kindInfo.kind,
                        share.tmdbMeta?.mediaType,
                      )}
                    />
                  </section>

                  <section class="share-detail__archive-section">
                    <div class="share-detail__section-heading">
                      <span>{t("sharePublic.detail.sectionDetail")}</span>
                    </div>
                    <dl class="share-detail__archive-list">
                      <div class="share-detail__archive-item">
                        <dt>{t("sharePublic.detail.createdAt")}</dt>
                        <dd>{formatDateTime(share.createdAt)}</dd>
                      </div>
                      <div class="share-detail__archive-item">
                        <dt>{t("sharePublic.detail.createdBy")}</dt>
                        <dd>
                          {share.sourceType === "crawl" ? t("sharePublic.detail.sourceCrawl") : t("sharePublic.detail.sourceManual")}
                        </dd>
                      </div>
                      <div class="share-detail__archive-item">
                        <dt>{t("sharePublic.detail.viewCount")}</dt>
                        <dd>{share.viewCount}</dd>
                      </div>
                      {share.fileTree?.probedAt && (
                        <div class="share-detail__archive-item">
                          <dt>{t("sharePublic.detail.probedAt")}</dt>
                          <dd>{formatDateTime(share.fileTree.probedAt)}</dd>
                        </div>
                      )}
                    </dl>
                  </section>
                </section>
              </div>

              {/* 内容清单（0922 T1.3）：文件树条目平铺 + 部号/集号徽章 + evidence 命中影视信息；
                  替代原「包含作品」works 聚合卡（聚合只认 TMDB 命中的部，未命中的条目对用户不存在） */}
              <ContentList
                tree={tree}
                works={
                  (share.shareItems ?? []).length
                    ? (share.shareItems ?? []).map(toContentWork)
                    : (share.worksFilms ?? [])
                }
                truncated={Boolean(share.fileTree?.truncated)}
                platform={share.platform}
                highlightFid={resumeFid.value || null}
                onPlayFile={handlePlayFile}
                onPlayPrefetch={handlePlayPrefetch}
              />

              {/* 相关资源（2026-11-20 收录优化②）：同标签资源内链，给长尾详情页补可抓取图谱 */}
              <RelatedResources shareId={share.id} />
            </section>
          </main>
        </div>
      );
    };
  },
});
