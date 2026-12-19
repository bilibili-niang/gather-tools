import { defineComponent, onBeforeUnmount, PropType, ref } from "vue";
import { Button } from "@pkg/ui";
import type { ShareItem } from "@/api/share";
import "./index.scss";
import { useI18n } from "vue-i18n";

export default defineComponent({
  name: "ResourceAccessCard",
  props: {
    share: { type: Object as PropType<ShareItem>, required: true },
    onCopy: {
      type: Function as PropType<(value: string) => Promise<boolean>>,
      required: true,
    },
    onOpen: { type: Function as PropType<(url: string) => void>, required: true },
    onReport: {
      type: Function as PropType<() => void>,
      default: undefined,
    },
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 复制反馈态：链接/提取码复制后 1.6s 内显示「已复制」 ----
    const copiedField = ref<"link" | "code" | null>(null);
    let resetTimer: number | undefined;

    onBeforeUnmount(() => window.clearTimeout(resetTimer));

    // ---- 复制处理：调用父组件复制回调成功后短暂点亮对应字段 ----
    const copy = async (value: string, field: "link" | "code") => {
      const ok = await props.onCopy(value);
      if (!ok) return;
      copiedField.value = field;
      window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        copiedField.value = null;
      }, 1600);
    };

    return () => (
      <section class="share-access-card">
        <div class="share-access-card__actions">
          <Button
            type="primary"
            size="large"
            class="share-access-card__open"
            onClick={() => props.onOpen(props.share.url)}
          >
            {t("sharePublic.card.openLink")}
          </Button>
          <Button
            size="large"
            variant="outlined"
            class="share-access-card__copy"
            onClick={() => copy(props.share.url, "link")}
          >
            {copiedField.value === "link" ? t("sharePublic.card.access.copied") : t("sharePublic.card.access.copyLink")}
          </Button>
          {props.onReport && (
            <Button
              size="large"
              variant="text"
              class="share-access-card__report"
              onClick={() => props.onReport?.()}
            >
              {t("sharePublic.card.access.report")}
            </Button>
          )}
        </div>
        {props.share.extractCode ? (
          <button
            type="button"
            class={[
              "share-access-card__code",
              {
                "share-access-card__code--copied":
                  copiedField.value === "code",
              },
            ]}
            onClick={() => copy(props.share.extractCode || "", "code")}
          >
            <span class="share-access-card__code-label">{t("sharePublic.card.fExtract")}</span>
            <code class="share-access-card__code-value">
              {props.share.extractCode}
            </code>
            <span class="share-access-card__code-hint">
              {copiedField.value === "code" ? t("sharePublic.card.access.copied") : t("sharePublic.card.access.clickCopy")}
            </span>
          </button>
        ) : (
          <div class="share-access-card__code-empty">{t("sharePublic.card.access.noCode")}</div>
        )}
      </section>
    );
  },
});
