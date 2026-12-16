/**
 * 相关资源区块（2026-11-20 收录优化②；2026-12-15 增「作品类别」模式）
 *
 * 目的：给详情页 / 作品页补内链。搜索引擎对「sitemap 里列出但没有任何内链指向」的
 * 长尾页信任度天然更低——内链是把 sitemap 条目变成可抓取图谱的关键。
 *
 * 双模式（2026-12-15）：推荐维度不同，按入参自动切换——
 *   A. 作品类别模式（传 genres + excludeId）：用作品归一后的题材分类（剧情/奇幻/动作…）
 *      查同类别作品卡，跳作品详情。作品页用，替代原先「按网盘资源标签」的错误维度。
 *   B. 资源标签模式（仅传 shareId，旧逻辑）：取该网盘资源的人工标签，查同标签资源，跳资源详情。
 *      资源详情页沿用。
 *
 * 为什么改：作品页此前传选中版本的 shareId 走 B 模式，推荐出的全是「同网盘标签」资源，
 * 与作品题材无关。作品详情接口本就下发 genres、后端 listItems 本就支持 genre 筛选，
 * 只是组件没接上。详见 .docs/12-15/相关资源按作品类别推荐方案.md。
 *
 * 三态：骨架屏（加载）/ 网格（有数据）/ 不渲染（无类别或无标签、查不到结果）。
 */
import { computed, defineComponent, onMounted, ref, watch } from "vue";
import { ResourceCard } from "@pkg/core";
import { getShareDetail, listShares, listItems, type ShareItem, type ShareItemCard } from "@/api/share";
import { platformIconFor } from "@/constants/platformIcons";
import { TMDB_GENRE_WHITELIST } from "@/constants/share";
import WorkCardItem from "@/views/share/home/components/WorkCardItem";
import { useI18n } from "vue-i18n";
import "./index.scss";

/** 单次取多少条相关资源 */
const RELATED_SIZE = 8;

/** 取首个命中后端白名单的类别作为查询锚点（归一后的 tv 类目如「动作冒险」不在白名单，须过滤） */
function pickPrimaryGenre(genres: string[] | null | undefined): string {
  const list = Array.isArray(genres) ? genres : [];
  return list.find((g) => (TMDB_GENRE_WHITELIST as readonly string[]).includes(String(g))) ?? "";
}

export default defineComponent({
  name: "RelatedResources",
  props: {
    /** 资源标签模式：本资源 id（拉标签 + 从同标签结果里排除自己） */
    shareId: { type: String, default: "" },
    /** 作品类别模式：作品归一后的 genres（命中白名单者作查询锚点）。传了即走类别模式 */
    genres: { type: Array as () => string[], default: () => [] },
    /** 作品类别模式：当前作品 workId，从同类别结果里排除自己 */
    excludeId: { type: String, default: "" },
  },
  setup(props) {
    const { t } = useI18n();
    const list = ref<ShareItem[]>([]);
    const workList = ref<ShareItemCard[]>([]);
    const loading = ref(true);
    /** 类别模式：命中的主类别名（区块标题旁的说明） */
    const genreName = ref("");
    /** 标签模式：标签名 */
    const tagName = ref("");
    /** 已用过的锚点（tag id 或 genre 名），避免重复请求 */
    let requestedAnchor = "";

    /** 是否走作品类别模式 */
    const byGenre = () => pickPrimaryGenre(props.genres) !== "";

    const loadByGenre = async (genre: string) => {
      const res = await listItems({
        current: 1,
        size: RELATED_SIZE + 1,
        genre,
        sort: "viewCount",
      });
      genreName.value = genre;
      tagName.value = "";
      if (res?.isSuccess()) {
        const records = res.getData()?.records ?? [];
        workList.value = records
          .filter((r) => r.workId !== props.excludeId && r.id !== props.excludeId)
          .slice(0, RELATED_SIZE);
      }
      list.value = [];
    };

    const loadByTag = async (shareId: string) => {
      // 1) 拿本资源标签
      const detailRes = await getShareDetail(shareId);
      const tags = detailRes?.isSuccess() ? (detailRes.getData()?.tags ?? []) : [];
      if (!tags.length) {
        list.value = [];
        tagName.value = "";
        return;
      }

      // 2) 选单个标签：优先「资源分类」类（typeId/typeName 齐全），否则第一个
      const typed = tags.find((item) => item.typeName && item.typeId);
      const tag = typed ?? tags[0];
      if (!tag?.id) return;
      tagName.value = tag.name ?? "";
      genreName.value = "";

      // 3) 查同标签的其他资源
      const res = await listShares({
        current: 1,
        size: RELATED_SIZE + 1,
        tagIds: [tag.id],
        sort: "viewCount",
      });
      if (res?.isSuccess()) {
        const records = res.getData()?.records ?? [];
        list.value = records
          .filter((r) => r.id !== shareId)
          .slice(0, RELATED_SIZE);
      }
      workList.value = [];
    };

    const load = async () => {
      // 类别模式无有效类别 → 不渲染（无作品题材时不做热门全量兜底，避免误导）
      const genre = pickPrimaryGenre(props.genres);
      const mode = genre ? "genre" : props.shareId ? "tag" : "";
      if (!mode) {
        list.value = [];
        workList.value = [];
        loading.value = false;
        return;
      }
      const anchor = mode === "genre" ? genre : props.shareId;
      if (anchor === requestedAnchor) {
        loading.value = false;
        return;
      }
      requestedAnchor = anchor;
      loading.value = true;
      try {
        if (mode === "genre") await loadByGenre(genre);
        else await loadByTag(props.shareId);
      } finally {
        loading.value = false;
      }
    };

    onMounted(load);
    // SPA 内跳到另一个作品/资源（同组件复用）时重拉
    watch(
      () => [pickPrimaryGenre(props.genres), props.shareId, props.excludeId] as const,
      () => {
        requestedAnchor = "";
        void load();
      }
    );

    /** 副标题：类别模式显示「同『奇幻』类别」，标签模式显示「同『X』标签」 */
    const subtitle = computed(() => {
      if (genreName.value) return t("sharePublic.card.related.sameGenre", { name: genreName.value });
      if (tagName.value) return t("sharePublic.card.related.sameTag", { name: tagName.value });
      return "";
    });
    const hasData = computed(() => list.value.length > 0 || workList.value.length > 0);

    return () => {
      // 无数据 → 整块不渲染（不占位、不出空态文案）
      if (!loading.value && !hasData.value) return null;

      return (
        <section class="related-resources" aria-label={t("sharePublic.card.related.title")}>
          <div class="related-resources__header">
            <h2 class="related-resources__title">{t("sharePublic.card.related.title")}</h2>
            {subtitle.value && <span class="related-resources__tag">{subtitle.value}</span>}
          </div>

          {loading.value ? (
            <div class="related-resources__grid" aria-busy="true">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} class="related-resources__skeleton" />
              ))}
            </div>
          ) : (
            <div class="related-resources__grid">
              {/* 卡片直接作为 grid item（与 HotResourcesSection 同构）：
                  包一层 div 会停下 blockification，a.card-wrap 保持 inline 致 aspect-ratio 失效 */}
              {workList.value.length
                ? workList.value.map((item) => <WorkCardItem key={item.id} work={item} />)
                : list.value.map((item) => (
                    <ResourceCard
                      key={item.id}
                      item={item}
                      to={`/share/detail/${item.id}`}
                      platformIcon={platformIconFor(item.platform)}
                    />
                  ))}
            </div>
          )}
        </section>
      );
    };
  },
});
