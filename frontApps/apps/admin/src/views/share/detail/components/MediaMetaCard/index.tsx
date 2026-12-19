import { computed, defineComponent, PropType } from "vue";
import { Tag } from "@pkg/ui";
import type { TmdbMeta } from "@/api/share";
import { TMDB_SOURCE_LABEL } from "@/constants/share";
import "./index.scss";
import { useI18n } from "vue-i18n";

// 影片信息：纯内容区块（标题/标签/简介），卡片壳与"影片信息"标题由页面组装
export default defineComponent({
  name: "MediaMetaCard",
  props: {
    tmdbMeta: {
      type: Object as PropType<TmdbMeta | null>,
      required: true,
    },
    // 类型徽章已在页头展示同一语义（如「游戏资源」）时隐藏卡内重复的类型 Tag
    hideMediaTypeTag: { type: Boolean, default: false },
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 派生展示文案：年份 / 影视类型 / 数据来源 ----
    const releaseLabel = computed(() => {
      if (props.tmdbMeta?.year) return String(props.tmdbMeta.year);
      if (props.tmdbMeta?.releaseDate) return props.tmdbMeta.releaseDate;
      return t("sharePublic.card.media.yearUnknown");
    });

    const mediaTypeLabel = computed(() => {
      if (props.tmdbMeta?.mediaType === "game") return t("sharePublic.card.media.typeGame");
      return props.tmdbMeta?.mediaType === "tv"
        ? t("sharePublic.card.media.typeTv")
        : t("sharePublic.card.media.typeMovie");
    });

    const sourceLabel = computed(() => {
      return TMDB_SOURCE_LABEL[props.tmdbMeta?.source ?? 'tmdb'] ?? 'TMDB';
    });

    return () => (
      <div class="media-meta-card">
        {props.tmdbMeta && !props.tmdbMeta.notFound ? (
          <>
            <div class="media-meta-card__title-row">
              <div class="media-meta-card__title-block">
                <h2>{props.tmdbMeta.title}</h2>
                {props.tmdbMeta.originalTitle && (
                  <p>{props.tmdbMeta.originalTitle}</p>
                )}
              </div>
              <div class="media-meta-card__meta" aria-label={t("sharePublic.card.media.metaAria")}>
                <Tag>{releaseLabel.value}</Tag>
                {!props.hideMediaTypeTag && <Tag>{mediaTypeLabel.value}</Tag>}
                {props.tmdbMeta.voteAverage !== null && (
                  <Tag color="orange">
                    {t("sharePublic.card.media.score", { v: props.tmdbMeta.voteAverage.toFixed(1) })}
                  </Tag>
                )}
                {props.tmdbMeta.genres.map((genre) => (
                  <Tag key={genre}>{genre}</Tag>
                ))}
              </div>
            </div>
            {props.tmdbMeta.overview && (
              <p class="media-meta-card__overview">{props.tmdbMeta.overview}</p>
            )}
            <p class="media-meta-card__source">{t("sharePublic.card.media.sourceFrom", { source: sourceLabel.value })}</p>
          </>
        ) : (
          <div class="media-meta-card__empty-content">
            <p>
              {props.tmdbMeta?.notFound
                ? t("sharePublic.card.media.notMatched")
                : t("sharePublic.card.media.matching")}
            </p>
          </div>
        )}
      </div>
    );
  },
});
