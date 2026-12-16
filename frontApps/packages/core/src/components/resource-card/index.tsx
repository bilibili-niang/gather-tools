import { computed, defineComponent, type PropType } from "vue";
import PosterCard from "../poster-card";
import { tmdbImageUrl, bridgeT } from "@pkg/utils";
import { LINK_STATUS, PLATFORM_LABELS_CARD as PLATFORM_LABELS } from "@pkg/config";

const PLATFORM_CLASSES: Record<string, string> = {
  ALIYUN: "resource-card--platform-aliyun",
  QUARK: "resource-card--platform-quark",
  BAIDU: "resource-card--platform-baidu",
  PAN_115: "resource-card--platform-pan115",
  LANZOU: "resource-card--platform-lanzou",
  PAN_123: "resource-card--platform-pan123",
  ONEDRIVE: "resource-card--platform-onedrive",
  GOOGLE: "resource-card--platform-google",
  OTHER: "resource-card--platform-other",
};



const LINK_STATUS_CLASSES: Record<number, string> = {
  [LINK_STATUS.UNCHECKED]: "resource-card__status--unchecked",
  [LINK_STATUS.VALID]: "resource-card__status--valid",
  [LINK_STATUS.INVALID]: "resource-card__status--invalid",
  [LINK_STATUS.ERROR]: "resource-card__status--error",
};

/**
 * 链接状态文案：key + 中文兜底（.docs/11-25/admin多语言需求.md）。
 * 包内组件无组件实例上下文依赖，走 i18nBridge；中文仅在宿主未注册翻译桥时兜底。
 */
const LINK_STATUS_TEXT: Record<number, { key: string; fallback: string }> = {
  [LINK_STATUS.UNCHECKED]: { key: "sharePublic.card.res.linkStatus.unchecked", fallback: "待检测" },
  [LINK_STATUS.VALID]: { key: "sharePublic.card.res.linkStatus.valid", fallback: "链接有效" },
  [LINK_STATUS.INVALID]: { key: "sharePublic.card.res.linkStatus.invalid", fallback: "链接已失效" },
  [LINK_STATUS.ERROR]: { key: "sharePublic.card.res.linkStatus.error", fallback: "检测异常" },
};

/** 收录时间文案 key + 兜底（绝对日期为纯数字，无需翻译） */
const TIME_RECENT = { key: "sharePublic.card.res.time.recent", fallback: "最近收录" };
const TIME_TODAY = { key: "sharePublic.card.res.time.today", fallback: "今日收录" };
const TIME_DAYS_AGO = { key: "sharePublic.card.res.time.daysAgo", fallback: "{n} 天前收录" };

function formatResourceTime(value?: string): string {
  if (!value) return bridgeT(TIME_RECENT.key, TIME_RECENT.fallback);

  const time = new Date(value);
  if (Number.isNaN(time.getTime())) return bridgeT(TIME_RECENT.key, TIME_RECENT.fallback);

  const days = Math.max(
    0,
    Math.floor((Date.now() - time.getTime()) / 86400000),
  );
  if (days === 0) return bridgeT(TIME_TODAY.key, TIME_TODAY.fallback);
  if (days < 30)
    return bridgeT(TIME_DAYS_AGO.key, TIME_DAYS_AGO.fallback, { n: days });
  return `${time.getFullYear()}-${String(time.getMonth() + 1).padStart(2, "0")}`;
}

/** 0922 T2.2：字节数人性化（卡片常显资源大小；包内私有，避免反向依赖 app） */
function formatBytes(value: number | null | undefined): string | null {
  if (!value || value < 0) return null;
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
}

// 资源卡：PosterCard 壳 + 资源信息层（链接状态/平台/标题/收录与浏览）；
// 壳负责卡片视觉、3D 倾斜、背景图与空态，这里只拼装业务内容
export default defineComponent({
  name: "ResourceCard",
  props: {
    item: {
      type: Object as PropType<{
        id: string;
        title: string;
        /** 后端统一产出的展示标题（刮削名或保守清洗原文）；短剧不再裸显原始命名 */
        displayTitle?: string | null;
        platform: string;
        viewCount: number;
        extractCode?: string | null;
        createdAt?: string;
        updatedAt?: string;
        linkStatus?: number;
        /** 扁平海报路径（作品版本行等无 tmdbMeta 的轻量行） */
        posterPath?: string | null;
        /** 收录来源（telegram=TG 网盘频道，卡头显示来源徽章） */
        source?: string | null;
        tmdbMeta?: {
          posterPath?: string | null;
          /** 0922 T2.2：评分常显（完整列表行/作品版本行的 tmdbMeta/voteAverage） */
          voteAverage?: number | null;
        } | null;
        /** 0922 T2.2：资源大小常显（完整列表行带 fileTree；作品版本行由接口投影 totalSize 展平到此） */
        fileTree?: { totalSize?: number | null } | null;
        totalSize?: number | null;
      }>,
      required: true,
    },
    to: {
      type: String,
      default: "",
    },
    /** 外部链接（影片详情页版本卡直跳网盘）：有值时优先于 to，点击新标签打开不内部下钻 */
    href: {
      type: String,
      default: "",
    },
    /** 底部动作文案（留空回退「查看详情」；外链卡传「打开链接」，需已注册 i18n 时传 key 对应文案） */
    actionLabel: {
      type: String,
      default: "",
    },
    /** 底部动作图标 URL（作品详情页版本卡传网盘 logo）：有值时替代 actionText 渲染为图片 */
    actionIcon: {
      type: String,
      default: "",
    },
    /** 展示提取码标签（影片详情页版本卡：不再下钻，提取码直接上卡） */
    showExtractCode: {
      type: Boolean,
      default: false,
    },
    // FR-3b 已读标记：true 时根节点追加 resource-card--seen（透明度降权），可选 prop 不破坏既有调用
    seen: {
      type: Boolean,
      default: false,
    },
    // 平台彩色 icon URL（C 端统一网盘图标）：有值时平台位渲染 icon，未传时回退文字。
    // 图标资产不进 UI 包（业务资产归 app），由调用方传 URL，保持 @pkg/ui 无业务资源依赖。
    platformIcon: {
      type: String,
      default: "",
    },
  },
  setup(props) {
    const platformClass = computed(
      () =>
        PLATFORM_CLASSES[props.item.platform] || "resource-card--platform-other",
    );
    // 平台标签走卡片层 i18n key（zh-CN 值与 PLATFORM_META.short 逐字一致，视觉零变化）；
    // 不动 @pkg/config 共享常量，避免影响 admin 后台与前后端 parity 校验
    const platformLabel = computed(() => {
      const platform = props.item.platform;
      return bridgeT(
        `sharePublic.card.res.platform.${platform}`,
        PLATFORM_LABELS[platform] || platform,
      );
    });
    const linkStatus = computed(
      () => props.item.linkStatus ?? LINK_STATUS.UNCHECKED,
    );
    const statusClass = computed(
      () =>
        LINK_STATUS_CLASSES[linkStatus.value] ||
        "resource-card__status--unchecked",
    );
    const statusLabel = computed(() => {
      const text =
        LINK_STATUS_TEXT[linkStatus.value] ?? LINK_STATUS_TEXT[LINK_STATUS.UNCHECKED];
      return bridgeT(text.key, text.fallback);
    });
    // 收录时间语义 = 首次入库时间（createdAt）；updatedAt 会被链接复检等副作用刷新，不能代表收录
    const resourceTime = computed(() => formatResourceTime(props.item.createdAt));
    const posterUrl = computed(() => {
      // 完整列表行带 tmdbMeta，轻量行（作品版本等）带扁平 posterPath，二者取其一
      const posterPath = props.item.tmdbMeta?.posterPath ?? props.item.posterPath;
      return tmdbImageUrl(posterPath);
    });
    // 0922 T2.2：评分/大小常显段（无值不渲染，避免空段占位）
    const ratingLabel = computed(() => {
      const vote = props.item.tmdbMeta?.voteAverage;
      return vote != null && Number(vote) > 0
        ? bridgeT("sharePublic.card.list.scoreN", "{v} 分", {
            v: Number(vote).toFixed(1),
          })
        : null;
    });
    const sizeLabel = computed(
      () => formatBytes(props.item.fileTree?.totalSize ?? props.item.totalSize),
    );
    const hasMetaLine = computed(() => Boolean(ratingLabel.value || sizeLabel.value));
    // 卡片文案统一由 computed 取值：i18n 的 t 在同步 effect 中会滞后一拍，
    // computed 惰性求值才读到已切换的 locale（见 .temp/card-i18n/i18n-reactivity.mjs）
    const sourceLabel = computed(() =>
      bridgeT("sharePublic.card.res.tgChannel", "TG 频道"),
    );
    const extractCodeLabel = computed(() =>
      props.item.extractCode
        ? bridgeT("sharePublic.card.res.extractCode", "提取码 {code}", {
            code: props.item.extractCode,
          })
        : null,
    );
    // 后端统一产出的展示标题，缺失时回退原始 title（兼容未注入 displayTitle 的历史接口）
    const displayTitle = computed(() => props.item.displayTitle || props.item.title);
    const viewsLabel = computed(() =>
      bridgeT("sharePublic.card.work.viewN", "{n} 次浏览", { n: props.item.viewCount }),
    );
    const actionText = computed(
      () =>
        props.actionLabel || bridgeT("sharePublic.card.res.viewDetail", "查看详情"),
    );
    const imageAlt = computed(() =>
      bridgeT("sharePublic.card.res.posterAlt", "{title} 海报", {
        title: displayTitle.value,
      }),
    );
    const ariaLabel = computed(() =>
      bridgeT("sharePublic.card.res.viewResourceAria", "查看资源：{title}", {
        title: displayTitle.value,
      }),
    );

    return () => (
      <PosterCard
        image={posterUrl.value ?? undefined}
        imageAlt={imageAlt.value}
        to={props.href ? "" : props.to}
        href={props.href}
        ariaLabel={ariaLabel.value}
        seen={props.seen}
        rootClass={{
          [platformClass.value]: true,
          "resource-card--invalid": linkStatus.value === LINK_STATUS.INVALID,
          "resource-card--error": linkStatus.value === LINK_STATUS.ERROR,
        }}
      >
        {{
          info: () => (
            <>
              <div class="card-info-head">
                <span
                  class={[
                    "resource-card__status",
                    "resource-card__tag",
                    "card-info-status",
                    statusClass.value,
                  ]}
                >
                  {statusLabel.value}
                </span>
                {/* 底部已传网盘 logo（actionIcon）时不再渲染头部平台位，避免一张卡出现两个 logo */}
                {!props.actionIcon && (
                  <span
                    class={[
                      "resource-card__platform resource-card__tag card-info-platform",
                      { "resource-card__platform--icon": Boolean(props.platformIcon) },
                    ]}
                    title={platformLabel.value}
                  >
                    {props.platformIcon ? (
                      <img
                        class="resource-card__platform-icon"
                        src={props.platformIcon}
                        alt={platformLabel.value}
                      />
                    ) : (
                      platformLabel.value
                    )}
                  </span>
                )}
                {props.item.source === "telegram" && (
                  <span class="resource-card__source resource-card__tag card-info-source">{sourceLabel.value}</span>
                )}
                {props.showExtractCode && extractCodeLabel.value && (
                  <span class="resource-card__tag card-info-code">
                    {extractCodeLabel.value}
                  </span>
                )}
              </div>
              <h3 class="card-info-title">{displayTitle.value}</h3>
              {hasMetaLine.value && (
                <div class="card-info-meta-line">
                  {ratingLabel.value && <span>{ratingLabel.value}</span>}
                  {sizeLabel.value && <span>{sizeLabel.value}</span>}
                </div>
              )}
              <div class="card-info-secondary">
                <div class="card-info-meta">
                  <span>{resourceTime.value}</span>
                  <span>{viewsLabel.value}</span>
                </div>
                <div class="card-info-footer">
                  {props.actionIcon ? (
                    <img
                      class="resource-card__platform-icon"
                      src={props.actionIcon}
                      alt={platformLabel.value}
                      title={platformLabel.value}
                    />
                  ) : (
                    <span class="card-info-action">{actionText.value}</span>
                  )}
                </div>
              </div>
            </>
          ),
        }}
      </PosterCard>
    );
  },
});
