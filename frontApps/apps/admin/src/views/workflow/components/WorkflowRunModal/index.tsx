/**
 * WorkflowRunModal - 运行详情弹窗（2026-10-21 用户诉求：详情/运行效果弹窗化，不跳页）
 * 复用 useWorkflowRun（拉详情 + running 时 WS/轮询续播）+ RunStepTimeline（时间线/流式区）。
 * 弹窗关闭即卸载 → useWorkflowRun onScopeDispose 自动退订 WS 与清理轮询。
 */
import { defineComponent, computed, type PropType } from "vue";
import { Spin, Tag, Button, Empty } from "@pkg/ui";
import { useAppStore } from "@pkg/core";
import { useWorkflowRun } from "../../composables/useWorkflowRun";
import RunStepTimeline from "../RunStepTimeline";
import { fmtMs } from "../../utils";
import { RUN_STATUS_META } from "@/constants/workflow";
import "./index.scss";
import { useI18n } from "vue-i18n";

export default defineComponent({
  name: "WorkflowRunModal",
  props: {
    runId: { type: Number as PropType<number | null>, required: true }
  },
  emits: ["close"],
  setup(props, { emit }) {
    const { t } = useI18n();
    const runIdRef = computed(() => props.runId || 0);
    const { run, loading, loadError, liveDelta, cancelRunning } = useWorkflowRun(runIdRef);
    // 遮罩层叠序对齐全局 Modal 体系（useModal 同源），替代手写 z-index 魔法数
    const maskZIndex = useAppStore().getGlobalModalZIndex();

    return () => {
      if (!props.runId) return null;
      return (
        <div
          class="workflow-run-modal-mask"
          style={{ "--workflow-run-modal-z": String(maskZIndex) }}
          onClick={() => emit("close")}
        >
          <div class="workflow-run-modal" onClick={(e: Event) => e.stopPropagation()}>
            <header class="workflow-run-modal__head">
              <h3 class="workflow-run-modal__title">
                {run.value ? `${run.value.definitionName} · 运行 #${run.value.id}` : `运行 #${props.runId}`}
              </h3>
              {run.value && (() => {
                const meta = RUN_STATUS_META[run.value.status] || { label: run.value.status, color: "default" };
                return <Tag color={meta.color}>{meta.label}</Tag>;
              })()}
              {run.value && <span class="workflow-run-modal__meta">{t("workflow.editor.run.elapsed", { v: fmtMs(run.value.totalDurationMs) })}</span>}
              <div class="workflow-run-modal__spacer" />
              {run.value?.status === "running" && (
                <Button size="small" danger onClick={() => void cancelRunning()}>{t("workflow.editor.run.cancelRun")}</Button>
              )}
              <Button type="text" size="small" onClick={() => emit("close")}>✕</Button>
            </header>
            {run.value?.error && <div class="workflow-run-modal__error">{run.value.error}</div>}
            <div class="workflow-run-modal__body">
              {loading.value && !run.value ? (
                <div class="workflow-run-modal__loading"><Spin /></div>
              ) : loadError.value ? (
                <Empty description="运行详情加载失败" />
              ) : !run.value ? (
                <Empty description="运行不存在" />
              ) : (
                <RunStepTimeline steps={run.value.steps} liveDelta={liveDelta.value} />
              )}
            </div>
          </div>
        </div>
      );
    };
  }
});
