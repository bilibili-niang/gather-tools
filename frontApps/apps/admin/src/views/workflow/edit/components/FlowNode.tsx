/**
 * FlowNode - 画布自定义节点（2026-10-19 S6）
 * 单组件通吃 12 类型（type 决定图标/输出口）；状态灯边框由 node.class 外部驱动（运行时实时跳变）。
 * 条件节点双输出口（true/false），其余单出口；开始节点仅出口、输出节点仅入口。
 */
import { defineComponent, type PropType } from "vue";
import { Handle, Position } from "@vue-flow/core";
import { UiAntIcon } from "@pkg/ui";
import type { NodeTypeDescriptor } from "@/api/workflow";
import { useI18n } from "vue-i18n";

/** 注册表 icon 名补全 antd 命名（后端存短名，如 PlayCircle → PlayCircleOutlined） */
const antdIconName = (name: string): string => (name.endsWith("Outlined") || name.endsWith("Filled") ? name : `${name}Outlined`);

export default defineComponent({
  name: "WorkflowFlowNode",
  props: {
    /** vue-flow node 传入（slot props） */
    id: { type: String, required: true },
    type: { type: String, required: true },
    label: { type: String, default: "" },
    nodeKind: { type: String, default: "" },
    icon: { type: String, default: "" },
    /** 运行状态灯：idle/running/success/error/skipped（父级按 WS 事件设置 node.class） */
    status: { type: String, default: "idle" },
    selected: { type: Boolean, default: false },
    descriptorMeta: { type: Object as PropType<Record<string, NodeTypeDescriptor>>, required: true }
  },
  setup(props) {
    const { t } = useI18n();
    return () => {
      const isStart = props.nodeKind === "start";
      const isOutput = props.nodeKind === "output";
      const isCondition = props.nodeKind === "condition";
      const meta = props.descriptorMeta[props.nodeKind];
      return (
        <div
          class={[
            "workflow-flow-node",
            `workflow-flow-node--${props.status}`,
            `workflow-flow-node--${meta?.group || "data"}`,
            { "workflow-flow-node--selected": props.selected }
          ]}
        >
          {!isStart && <Handle type="target" position={Position.Top} />}
          <div class="workflow-flow-node__body">
            <span class="workflow-flow-node__icon">
              <UiAntIcon name={antdIconName(meta?.icon || "Block")} />
            </span>
            <span class="workflow-flow-node__name">{props.label || meta?.name || props.nodeKind}</span>
          </div>
          {isCondition ? (
            <>
              <Handle type="source" id="true" position={Position.Bottom} class="workflow-flow-node__handle-true" />
              <Handle type="source" id="false" position={Position.Bottom} class="workflow-flow-node__handle-false" />
              <span class="workflow-flow-node__port-label workflow-flow-node__port-label--true">{t("workflow.editor.flowNode.portTrue")}</span>
              <span class="workflow-flow-node__port-label workflow-flow-node__port-label--false">{t("workflow.editor.flowNode.portFalse")}</span>
            </>
          ) : (
            !isOutput && <Handle type="source" position={Position.Bottom} />
          )}
        </div>
      );
    };
  }
});
