import { defineComponent } from "vue";
import { Button } from "@pkg/ui";
import "./index.scss";
import { useI18n } from "vue-i18n";

/**
 * C 端列表「加载更多」（0922 T3.2 从 home 页抽出，category/search 共用）：
 * 替代 simple 分页器——无总数无页码的 ‹ 1／100 › 对 C 端不可用。
 */
export default defineComponent({
  name: "ShareLoadMore",
  props: {
    loading: { type: Boolean, default: false },
    hasMore: { type: Boolean, default: false },
  },
  emits: ["more"],
  setup(props, { emit }) {
    const { t } = useI18n();
    return () =>
      props.hasMore ? (
        <div class="share-load-more">
          <Button
            class="share-load-more__btn"
            type="primary"
            size="large"
            loading={props.loading}
            onClick={() => emit("more")}
          >
            {t("sharePublic.card.moreBtn")}
          </Button>
        </div>
      ) : null;
  },
});
