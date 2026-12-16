/**
 * RematchResultGrid - 重匹配弹窗结果网格（2026-12-12 样式统一 + 真分页）
 *
 * 统一候选卡片（MetaResultCard compact）+ @pkg/ui Pagination：
 * - 每页 6 张，>= 2 页时显示分页条，替代原「展开其余 N 条」平铺长列表；
 * - 三态：骨架屏（loading）/ 空态（resultsEmpty）/ 错误（error 优先于空态）。
 *
 * 交互：点卡即勾选（aria-pressed），海报角标显示选择顺序，1 号即主匹配；
 * 翻页不丢勾选（按结果键集合维护，跨页保留）。
 * 设计：.docs/12-12/重匹配弹窗样式统一与批量逐个确认方案.md
 */
import { computed, defineComponent, ref, watch, type PropType } from "vue";
import { Pagination } from "@pkg/ui";
import { bridgeT } from "@pkg/utils";
import type { TmdbSearchItem } from "@/api/share";
import MetaResultCard, {
  metaResultKeyOf,
} from "@/components/MetaResultCard";
import "./index.scss";

/** 每页卡片数（桌面 3 列 × 2 行；窄屏自动减列） */
const PAGE_SIZE = 6;

export default defineComponent({
  name: "RematchResultGrid",
  props: {
    results: { type: Array as PropType<TmdbSearchItem[]>, required: true },
    selected: { type: Array as PropType<TmdbSearchItem[]>, required: true },
    loading: { type: Boolean, default: false },
    /** 来源搜索失败时的错误提示（优先于空态展示） */
    error: { type: String as PropType<string | null>, default: null },
  },
  emits: ["toggle"],
  setup(props, { emit }) {
    const page = ref(1);
    // 新结果到达（新搜索/切换来源）时回到第 1 页
    watch(
      () => props.results,
      () => {
        page.value = 1;
      },
    );

    const orderOf = (item: TmdbSearchItem) =>
      props.selected.findIndex(
        (s) => metaResultKeyOf(s) === metaResultKeyOf(item),
      ) + 1;

    const pageCount = computed(() =>
      Math.max(Math.ceil(props.results.length / PAGE_SIZE), 1),
    );
    const pageResults = computed(() =>
      props.results.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE),
    );
    const showPagination = computed(
      () => !props.loading && !props.error && props.results.length > PAGE_SIZE,
    );

    return () => (
      <div class="rematch-result-grid">
        {props.loading && (
          <div class="rematch-result-grid__cards">
            {Array.from({ length: PAGE_SIZE }, (_, i) => (
              <div
                key={i}
                class="rematch-result-card--skeleton"
                aria-hidden="true"
              />
            ))}
          </div>
        )}
        {!props.loading && props.error && (
          <div class="rematch-result-grid__hint rematch-result-grid__hint--error">
            {props.error}
          </div>
        )}
        {!props.loading && !props.error && props.results.length === 0 && (
          <div class="rematch-result-grid__hint">
            {bridgeT(
              "shareAdmin.rematch.resultsEmpty",
              "未找到匹配结果，可修正搜索词后重试",
            )}
          </div>
        )}
        {!props.loading && !props.error && props.results.length > 0 && (
          <div class="rematch-result-grid__cards">
            {pageResults.value.map((item) => (
              <MetaResultCard
                key={metaResultKeyOf(item)}
                item={item}
                order={orderOf(item)}
                variant="compact"
                overviewTooltip
                onToggle={() => emit("toggle", item)}
              />
            ))}
          </div>
        )}
        {showPagination.value && (
          <div class="rematch-result-grid__pagination">
            <Pagination
              current={page.value}
              pageSize={PAGE_SIZE}
              total={props.results.length}
              size="small"
              showSizeChanger={false}
              onChange={(p: number) => (page.value = p)}
            />
          </div>
        )}
      </div>
    );
  },
});
