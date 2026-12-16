/**
 * MetaResultCard — 统一的影视候选结果卡片（2026-12-12 重匹配弹窗样式统一）
 *
 * 三处复用，视觉真源唯一：
 * - WorkTmdbRematchModal / RematchResultGrid（compact 紧凑网格）
 * - BatchRematchReviewModal（compact，批量逐条确认）
 * - TmdbManualMatchModal / MetaResultList（detailed 两栏列表，多显示原名/类型/简介/选择按钮）
 *
 * 交互：点卡即勾选（button + aria-pressed），顺序角标 1 = 主匹配。
 * 设计：.docs/12-12/重匹配弹窗样式统一与批量逐个确认方案.md
 */
import { defineComponent, type PropType } from "vue";
import { Button, Tag } from "@pkg/ui";
import { bridgeT, tmdbImageUrl } from "@pkg/utils";
import { KIND_TAG_LABEL } from "@/constants/share";
import type { TmdbSearchItem } from "@/api/share";
import "./index.scss";

/** 结果唯一键：来源 + 平台 ID（跨来源防 ID 撞选）；保留在此供旧 import 平滑迁移 */
export const metaResultKeyOf = (item: TmdbSearchItem) =>
  `${item.source}:${item.externalId}`;

export default defineComponent({
  name: "MetaResultCard",
  props: {
    item: { type: Object as PropType<TmdbSearchItem>, required: true },
    /** 0 = 未选中；>0 = 选中顺序（1 = 主匹配） */
    order: { type: Number, default: 0 },
    /** compact：紧凑网格（重匹配/批量）；detailed：两栏列表（手动匹配） */
    variant: {
      type: String as PropType<"compact" | "detailed">,
      default: "compact",
    },
    /** detailed 态标题 tooltip 用简介；compact 态由宿主传 title */
    overviewTooltip: { type: Boolean, default: false },
  },
  emits: ["toggle"],
  setup(props, { emit }) {
    const kindLabel = () =>
      KIND_TAG_LABEL[props.item.mediaType]?.label ?? props.item.mediaType;
    const orderLabel = () =>
      props.order === 1
        ? bridgeT("shareAdmin.rematch.selectedPrimary", "主匹配")
        : bridgeT("shareAdmin.rematch.selectedNth", "第 {n} 项", {
            n: props.order,
          });

    const renderPoster = () => (
      <span class="meta-result-card__poster">
        {props.item.posterPath ? (
          <img
            src={tmdbImageUrl(props.item.posterPath, "w200") || undefined}
            alt=""
          />
        ) : (
          <span class="meta-result-card__poster-empty">
            {bridgeT("shareAdmin.matchModal.noPoster", "暂无海报")}
          </span>
        )}
        {props.order > 0 && (
          <span
            class={{
              "meta-result-card__order": true,
              "meta-result-card__order--primary": props.order === 1,
            }}
            aria-label={orderLabel()}
          >
            {props.order === 1
              ? bridgeT("shareAdmin.matchModal.primaryShort", "主")
              : props.order}
          </span>
        )}
      </span>
    );

    const renderMeta = () => (
      <span class="meta-result-card__meta">
        <span class="meta-result-card__kind">{kindLabel()}</span>
        {props.item.voteAverage != null && (
          <span class="meta-result-card__rating">
            {bridgeT("shareAdmin.rematch.voteShort", "评分")}{" "}
            {props.item.voteAverage.toFixed(1)}
          </span>
        )}
        {props.variant === "detailed" && props.item.originalTitle && (
          <span class="meta-result-card__original">
            {props.item.originalTitle}
          </span>
        )}
      </span>
    );

    const renderCompact = () => (
      <>
        {renderPoster()}
        <span class="meta-result-card__info">
          <span class="meta-result-card__title" title={props.item.title}>
            {props.item.title}
            {props.item.year ? (
              <span class="meta-result-card__year">（{props.item.year}）</span>
            ) : null}
          </span>
          {renderMeta()}
          {props.order > 0 && (
            <span class="meta-result-card__state">{orderLabel()}</span>
          )}
        </span>
      </>
    );

    const renderDetailed = () => (
      <>
        {renderPoster()}
        <span class="meta-result-card__info">
          <span class="meta-result-card__title">
            <span class="meta-result-card__mediatype">{kindLabel()}</span>
            {props.item.title}
            {props.item.year ? (
              <span class="meta-result-card__year">({props.item.year})</span>
            ) : null}
            {props.item.voteAverage != null && (
              <span class="meta-result-card__rating">
                ★ {props.item.voteAverage.toFixed(1)}
              </span>
            )}
          </span>
          {props.item.originalTitle && (
            <span class="meta-result-card__original">
              {props.item.originalTitle}
            </span>
          )}
          {props.item.genres.length > 0 && (
            <span class="meta-result-card__genres">
              {props.item.genres.map((g) => (
                <Tag key={g}>{g}</Tag>
              ))}
            </span>
          )}
          {props.item.overview && (
            <span class="meta-result-card__overview">
              {props.item.overview.slice(0, 100)}...
            </span>
          )}
          <Button
            size="small"
            type={props.order > 0 ? "primary" : "default"}
            onClick={(e: MouseEvent) => {
              e.stopPropagation();
              emit("toggle");
            }}
          >
            {props.order > 0
              ? orderLabel()
              : bridgeT("shareAdmin.matchModal.selectThis", "选择此项")}
          </Button>
        </span>
      </>
    );

    return () => (
      <button
        type="button"
        class={{
          "meta-result-card": true,
          "meta-result-card--compact": props.variant === "compact",
          "meta-result-card--detailed": props.variant === "detailed",
          "meta-result-card--selected": props.order > 0,
        }}
        aria-pressed={props.order > 0}
        title={props.overviewTooltip ? props.item.overview : undefined}
        onClick={() => emit("toggle")}
      >
        {props.variant === "compact" ? renderCompact() : renderDetailed()}
      </button>
    );
  },
});
