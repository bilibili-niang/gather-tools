/**
 * RunStepTimeline - 运行步骤时间线（2026-10-19 S5/S7）
 * 双数据源复用：历史=落库 steps；实时=WS 事件累积的 liveSteps（同形状）。
 * 上半时间线（点击展开 I/O），下半 LLM 流式输出区（live 模式）。
 */
import { defineComponent, ref, computed, type PropType } from "vue";
import { Tag, Empty } from "@pkg/ui";
import type { WorkflowRunStepRow } from "@/api/workflow";
import { STEP_STATUS_META } from "@/constants/workflow";
import { fmtMs } from "../../utils";
import "./index.scss";
import { useI18n } from "vue-i18n";

export interface LiveStep {
  nodeId: string;
  nodeType: string;
  nodeName: string;
  status: "running" | "success" | "error" | "skipped";
  output?: Record<string, any>;
  error?: string;
  durationMs?: number | null;
}

/** step 行 → 统一展示行 */
const toRows = (steps: Array<WorkflowRunStepRow | LiveStep>): LiveStep[] =>
  steps.map(s => ({
    nodeId: s.nodeId,
    nodeType: s.nodeType,
    nodeName: s.nodeName,
    status: s.status,
    output: (s as WorkflowRunStepRow).output ?? (s as LiveStep).output,
    error: (s as WorkflowRunStepRow).error ?? (s as LiveStep).error,
    durationMs: s.durationMs ?? null
  }));

export default defineComponent({
  name: "RunStepTimeline",
  props: {
    steps: { type: Array as PropType<Array<WorkflowRunStepRow | LiveStep>>, required: true },
    /** 实时模式：显示流式输出区（llmDeltaText 非空时） */
    liveDelta: { type: Object as PropType<{ nodeId: string; text: string } | null>, default: null },
    /** 历史步骤已归档：与“暂无步骤记录”区分 */
    archived: { type: Boolean, default: false }
  },
  setup(props) {
    // ---- 展开态 / 步骤派生（展开行显示输入输出详情）----
    const { t } = useI18n();
    const expandedKey = ref<string | null>(null);
    const toggle = (key: string) => {
      expandedKey.value = expandedKey.value === key ? null : key;
    };

    const statusOf = (status: string) => STEP_STATUS_META[status] || { label: status, color: "default" };
    const rows = computed(() => toRows(props.steps));

    return () => (
      <div class="run-step-timeline">
        {rows.value.length === 0 ? (
          <Empty description={props.archived ? "步骤日志已归档（主表仅保留最近 14 天）" : "暂无步骤记录"} />
        ) : (
          <ul class="run-step-timeline__list">
            {rows.value.map(step => {
              const key = `${step.nodeId}`;
              const open = expandedKey.value === key;
              const meta = statusOf(step.status);
              const detail = step.error
                ? { error: step.error }
                : step.output ?? {};
              return (
                <li key={key} class={["run-step-timeline__item", `run-step-timeline__item--${step.status}`]}>
                  <button type="button" class="run-step-timeline__head" onClick={() => toggle(key)}>
                    <span class={["run-step-timeline__dot", `run-step-timeline__dot--${step.status}`]} />
                    <span class="run-step-timeline__name">{step.nodeName || step.nodeId}</span>
                    <span class="run-step-timeline__type">{step.nodeType}</span>
                    <Tag color={meta.color} class="run-step-timeline__tag">{meta.label}</Tag>
                    <span class="run-step-timeline__duration">{fmtMs(step.durationMs)}</span>
                    <span class="run-step-timeline__chevron" aria-hidden="true">{open ? "▾" : "▸"}</span>
                  </button>
                  {open && (
                    <pre class="run-step-timeline__detail">
                      {step.error ? step.error : JSON.stringify(detail, null, 2)}
                    </pre>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {props.liveDelta && props.liveDelta.text && (
          <div class="run-step-timeline__stream">
            <div class="run-step-timeline__stream-title">{t("workflow.editor.run.llmStream", { id: props.liveDelta.nodeId })}</div>
            <pre class="run-step-timeline__stream-body">{props.liveDelta.text}</pre>
          </div>
        )}
      </div>
    );
  }
});
