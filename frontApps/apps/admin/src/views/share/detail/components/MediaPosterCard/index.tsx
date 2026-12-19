import { computed, defineComponent, PropType, ref, watch } from "vue";
import { PosterCard } from "@pkg/core";
import type { TmdbMeta } from "@/api/share";
import PosterPlaceholder from "./Placeholder";
import "./index.scss";

import { tmdbImageUrl } from "@pkg/utils";
import { useI18n } from "vue-i18n";

// 详情页海报卡：PosterCard 壳 + 影视匹配空态（正在匹配/未匹配/无海报三态文案）；
// 倾斜参数比列表卡收敛（6/10），卡片视觉与列表完全同源
export default defineComponent({
  name: "MediaPosterCard",
  props: {
    tmdbMeta: {
      type: Object as PropType<TmdbMeta | null>,
      required: true,
    },
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 海报地址与空态派生：加载失败 / 未匹配 / 无海报三态 ----
    const posterLoadFailed = ref(false);

    watch(
      () => props.tmdbMeta?.posterPath,
      () => {
        posterLoadFailed.value = false;
      },
    );

    const posterUrl = computed(() => {
      if (!props.tmdbMeta?.posterPath) return "";
      // tmdbImageUrl 标注返回 string | null，入参非空时恒返回串；?? "" 收窄为 PosterCard image 的 string 形
      return tmdbImageUrl(props.tmdbMeta.posterPath) ?? "";
    });

    const hasPoster = computed(
      () =>
        !!props.tmdbMeta &&
        !props.tmdbMeta.notFound &&
        !!posterUrl.value &&
        !posterLoadFailed.value,
    );

    const emptyText = computed(() => {
      if (!props.tmdbMeta) return t("sharePublic.card.media.matching");
      if (props.tmdbMeta.notFound) return t("sharePublic.card.media.notMatched");
      return posterLoadFailed.value ? t("sharePublic.card.res.posterLoadFail") : t("sharePublic.card.media.noPoster");
    });

    return () => (
      <PosterCard
        rootClass="media-poster-card"
        image={hasPoster.value ? posterUrl.value : ""}
        imageAlt={hasPoster.value ? t("sharePublic.card.res.posterAlt", { title: props.tmdbMeta!.title }) : ""}
        aria-live="polite"
        tilt={{ maxTilt: 6, maxShift: 10 }}
        emptyText={emptyText.value}
      >
        {{
          empty: () => (
            <div class="media-poster-card__empty">
              <PosterPlaceholder />
              <p>{emptyText.value}</p>
            </div>
          ),
        }}
      </PosterCard>
    );
  },
});
