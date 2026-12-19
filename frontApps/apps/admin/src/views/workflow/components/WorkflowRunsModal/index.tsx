/**
 * WorkflowRunsModal - 运行历史弹窗（2026-10-21）：某工作流的全部运行列表，点行下钻运行详情弹窗。
 */
import { defineComponent, ref, watch, type PropType } from "vue";
import { Spin, Tag, Empty } from "@pkg/ui";
import { useAppStore, formatDate } from "@pkg/core";
import { listWorkflowRuns, type WorkflowRunRow } from "@/api/workflow";
import { RUN_STATUS_META } from "@/constants/workflow";
import { fmtMs } from "../../utils";
import "./index.scss";

export default defineComponent({
  name: "WorkflowRunsModal",
  props: {
    definitionId: { type: Number as PropType<number | null>, required: true },
    definitionName: { type: String, default: "" }
  },
  emits: ["close", "openRun"],
  setup(props, { emit }) {
    // ---- 运行历史状态：列表 / 加载态 / 当前展开的运行 id ----
    const { t } = useI18n();
    const rows = ref<WorkflowRunRow[]>([]);
    const loading = ref(false);
    const activeRunId = ref<number | null>(null);
    // 遮罩层叠序对齐全局 Modal 体系（useModal 同源），替代手写 z-index 魔法数；
    // 内嵌 WorkflowRunModal 后创建会取到更大值，父子叠层天然正确
    const maskZIndex = useAppStore().getGlobalModalZIndex();

    // ---- 数据加载：按 definitionId 拉运行历史（definitionId 变化即重载）----
    const load = async () => {
      if (!props.definitionId) return;
      loading.value = true;
      try {
        const res = await listWorkflowRuns({ current: 1, size: 50, definitionId: props.definitionId });
        const data = res?.isSuccess() ? res.getData() : null;
        if (data) rows.value = data.records;
      } finally {
        loading.value = false;
      }
    };

    watch(() => props.definitionId, () => void load(), { immediate: true });

    return () => {
      if (!props.definitionId) return null;
      return (
        <div
          class="workflow-runs-modal-mask"
          style={{ "--workflow-runs-modal-z": String(maskZIndex) }}
          onClick={() => emit("close")}
        >
          <div class="workflow-runs-modal" onClick={(e: Event) => e.stopPropagation()}>
            <header class="workflow-runs-modal__head">
              <h3 class="workflow-runs-modal__title">{t("workflow.editor.run.historyTitle", { name: props.definitionName })}</h3>
              <button type="button" class="workflow-runs-modal__close" onClick={() => emit("close")}>✕</button>
            </header>
            <div class="workflow-runs-modal__body">
              {loading.value ? (
                <div class="workflow-runs-modal__loading"><Spin /></div>
              ) : rows.value.length === 0 ? (
                <Empty description="该工作流还没有运行记录" />
              ) : (
                <ul class="workflow-runs-modal__list">
                  {rows.value.map(r => {
                    const meta = RUN_STATUS_META[r.status] || { label: r.status, color: "default" };
                    return (
                      <li key={r.id}>
                        <button
                          type="button"
                          class={["workflow-runs-modal__row", { "workflow-runs-modal__row--failed": r.status === "failed" }]}
                          onClick={() => { activeRunId.value = r.id; }}
                        >
                          <span class="workflow-runs-modal__rid">#{r.id}</span>
                          <Tag color={meta.color}>{meta.label}</Tag>
                          <span class="workflow-runs-modal__dur">{fmtMs(r.totalDurationMs)}</span>
                          <span class="workflow-runs-modal__time">{formatDate(r.createdAt)}</span>
                          {r.error && <span class="workflow-runs-modal__err">{r.error}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
          {activeRunId.value !== null && (
            <WorkflowRunModalInner runId={activeRunId.value} onClose={() => { activeRunId.value = null; void load(); }} />
          )}
        </div>
      );
    };
  }
});

/** 嵌套详情弹窗：单独引组件（避免循环 import 写在顶部） */
import { defineAsyncComponent } from "vue";
import { useI18n } from "vue-i18n";
const WorkflowRunModalInner = defineAsyncComponent(() => import("../WorkflowRunModal"));
