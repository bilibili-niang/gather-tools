/**
 * Share Rank - C 端榜单页（R7）
 *
 * 热度榜（全量按浏览量）/ 近一周上新（7 天内收录按浏览量）。
 * 行点击跳详情页；海报经 tmdbImageUrl 代理拼接。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §9.4
 */
import { defineComponent, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { Empty, Spin } from "@pkg/ui";
import { tmdbImageUrl } from "@pkg/utils";
import LandingHeader from "@/components/landing/LandingHeader";
import { getShareRank, type ShareRankItem } from "@/api/share";
import type { RouteMeta } from "@/router/routeMeta";
import "./index.scss";
import { useI18n } from "vue-i18n";

export const routeMeta: RouteMeta = {
  title: "榜单",
  icon: "trend-two",
  order: 9,
  requiresAuth: false,
  hideInMenu: true,
  purePage: true,
  description: "攒点工具资源热度榜单：按浏览热度与更新时间排序的优质网盘资源排行，每日更新。",
  keywords: ["资源榜单", "网盘排行", "热门资源", "资源分享", "热度榜"],
};

type RankType = "hot" | "weekly";

const TABS: Array<{ key: RankType; labelKey: string }> = [
  { key: "hot", labelKey: "sharePublic.rank.tabHot" },
  { key: "weekly", labelKey: "sharePublic.rank.tabWeekly" },
];

export default defineComponent({
  name: "ShareRank",
  setup() {
    const { t } = useI18n();
    const route = useRoute();
    const router = useRouter();
    const active = ref<RankType>(
      route.query.type === "weekly" ? "weekly" : "hot"
    );
    const loading = ref(false);
    const items = ref<ShareRankItem[]>([]);
    const requestSeq = ref(0);

    const load = async () => {
      const seq = ++requestSeq.value;
      loading.value = true;
      try {
        const res = await getShareRank(active.value, 20);
        if (seq !== requestSeq.value) return;
        if (res?.isSuccess()) items.value = res.getData() ?? [];
      } finally {
        if (seq === requestSeq.value) loading.value = false;
      }
    };

    const switchTab = (key: RankType) => {
      if (active.value === key) return;
      active.value = key;
      items.value = [];
      void router.replace({ query: { ...route.query, type: key } });
      void load();
    };

    const goDetail = (item: ShareRankItem) => {
      if (item.workId) void router.push(`/share/work/${item.workId}`);
      else void router.push(`/share/detail/${item.id}`);
    };

    watch(
      () => route.query.type,
      (type) => {
        const next = type === "weekly" ? "weekly" : "hot";
        if (active.value !== next) {
          active.value = next;
          void load();
        }
      }
    );

    onMounted(load);

    return () => (
      <div class="share-rank-page">
        <LandingHeader />
        <div class="rank-body">
          <h1 class="rank-title">{t("sharePublic.card.rank.title")}</h1>
          <div class="rank-tabs" role="tablist">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                class={["rank-tab", { "is-active": active.value === tab.key }]}
                onClick={() => switchTab(tab.key)}
              >
                {t(tab.labelKey)}
              </button>
            ))}
          </div>

          {loading.value ? (
            <div class="rank-loading">
              <Spin />
            </div>
          ) : items.value.length ? (
            <ol class="rank-list">
              {items.value.map((item) => (
                <li
                  key={item.id}
                  class="rank-row"
                  onClick={() => goDetail(item)}
                >
                  <span class={["rank-no", { "is-top": item.rank <= 3 }]}>
                    {item.rank}
                  </span>
                  {item.posterPath ? (
                    // tmdbImageUrl 标注 string | null，入参非空恒返回串；?? undefined 收窄 img src 形
                    <img
                      class="rank-poster"
                      src={tmdbImageUrl(item.posterPath) ?? undefined}
                      alt={item.displayTitle || item.title}
                      loading="lazy"
                    />
                  ) : (
                    <span class="rank-poster is-empty" aria-hidden />
                  )}
                  <span class="rank-info">
                    <span class="rank-name">{item.displayTitle || item.title}</span>
                    <span class="rank-meta">
                      {item.year ? `${t("sharePublic.card.work.yearN", { y: item.year })} · ` : ""}
                      {t("sharePublic.card.work.viewN", { n: item.viewCount })}
                      {item.rating ? ` · ${t("sharePublic.card.work.scoreN", { v: Number(item.rating).toFixed(1) })}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <Empty description={active.value === "weekly" ? t("sharePublic.rank.emptyWeekly") : t("common.noData")} />
          )}
        </div>
      </div>
    );
  },
});
