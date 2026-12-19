import { computed, defineComponent, reactive, ref, type PropType } from "vue";
import { Button, Input } from "@pkg/ui";
import { submitShareReport } from "@/api/share";
import "./index.scss";
import { useI18n } from "vue-i18n";

/**
 * 侵权投诉弹窗（C 端，免登录提交）
 * 从资源详情页发起：填写投诉说明（10~500 字）+ 选填联系方式 → POST /api/share/report
 * 提交成功展示确认态并自动关闭；重复投诉/限流由后端 429 拦截并提示
 */
export default defineComponent({
  name: "ShareReportModal",
  props: {
    shareId: { type: String, required: true },
    shareTitle: { type: String, default: "" },
    onClose: { type: Function as PropType<() => void>, required: true },
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 表单状态 / 长度校验（说明 10~500 字，联系方式 ≤100）----
    const form = reactive({ reason: "", contact: "" });
    const submitting = ref(false);
    const submitted = ref(false);

    const REASON_MIN = 10;
    const REASON_MAX = 500;

    const reasonLength = computed(() => form.reason.trim().length);
    const canSubmit = computed(
      () =>
        reasonLength.value >= REASON_MIN &&
        reasonLength.value <= REASON_MAX &&
        form.contact.trim().length <= 100 &&
        !submitting.value,
    );

    // ---- 提交：构造侵权投诉请求（失败 toast 由 api 层统一，表单留存可重试）----
    const submit = async () => {
      if (!canSubmit.value || submitting.value) return;
      submitting.value = true;
      try {
        const res = await submitShareReport({
          reportShareId: props.shareId,
          reportType: "infringement",
          reason: form.reason,
          contact: form.contact.trim() || null,
        });
        // 失败 toast 已由 api 层统一提示，这里只流程退出（表单留存可重试）
        if (!res?.isSuccess()) return;
        submitted.value = true;
      } finally {
        submitting.value = false;
      }
    };

    // ---- 渲染辅助：确认态 / 投诉表单两分支 ----
    const close = () => props.onClose?.();

    return () => (
      <div class="share-report-modal">
        {submitted.value ? (
          <div class="share-report__done">
            <span class="share-report__done-icon" aria-hidden="true">
              ✓
            </span>
            <p class="share-report__done-title">{t("sharePublic.card.report.doneTitle")}</p>
            <p class="share-report__done-desc">{t("sharePublic.card.report.doneDesc")}</p>
            <Button type="primary" onClick={close}>
              {t("sharePublic.card.report.ok")}
            </Button>
          </div>
        ) : (
          <div class="share-report__form">
            <div class="share-report__target">
              {t("sharePublic.card.report.targetLabel")}<strong>{props.shareTitle || t("sharePublic.card.report.targetFallback")}</strong>
            </div>
            <div class="share-report__field">
              <label class="share-report__label" for="share-report-reason">
                {t("sharePublic.card.report.reasonLabel")} <span class="share-report__required">*</span>
              </label>
              {/* @pkg/ui 的 Input 封装无 TextArea 静态子组件，多行走 type="textarea"（封装层转 AntInput.TextArea） */}
              <Input
                type="textarea"
                id="share-report-reason"
                v-model:value={form.reason}
                rows={5}
                maxlength={REASON_MAX}
                placeholder={t("sharePublic.card.report.reasonPlaceholder")}
              />
              <span
                class={[
                  "share-report__count",
                  reasonLength.value < REASON_MIN && "share-report__count--lacking",
                ]}
              >
                {t("sharePublic.card.report.reasonCount", { n: reasonLength.value, max: REASON_MAX, min: REASON_MIN })}
              </span>
            </div>
            <div class="share-report__field">
              <label class="share-report__label" for="share-report-contact">
                {t("sharePublic.card.report.contactLabel")}
              </label>
              <Input
                id="share-report-contact"
                v-model:value={form.contact}
                maxlength={100}
                placeholder={t("sharePublic.card.report.contactPlaceholder")}
              />
            </div>
            <p class="share-report__tip">{t("sharePublic.card.report.tip")}</p>
            <div class="share-report__actions">
              <Button onClick={close}>{t("core.confirm.cancel")}</Button>
              <Button
                type="primary"
                loading={submitting.value}
                disabled={!canSubmit.value}
                onClick={submit}
              >
                {t("sharePublic.card.report.submit")}
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  },
});
