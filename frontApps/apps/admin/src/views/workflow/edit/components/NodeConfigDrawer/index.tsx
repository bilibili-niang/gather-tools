/**
 * NodeConfigDrawer - 节点配置抽屉（2026-10-19 S6）
 * 表单按 node-types 的 configSchema 动态渲染（后端单源下发，复用 cron configSchema 机制）；
 * 底部展示「可引用上游变量」清单（outputHint 提示，{{引用}} 手输）。
 */
import { defineComponent, ref, watch, computed, type PropType } from "vue";
import { Button, Input, Select, Switch, message } from "@pkg/ui";
import type { ConfigField, NodeTypeDescriptor, WorkflowNodeConfig, WorkflowEdgeConfig } from "@/api/workflow";
import "./index.scss";
import { useI18n } from "vue-i18n";

export default defineComponent({
  name: "NodeConfigDrawer",
  props: {
    open: { type: Boolean, required: true },
    node: { type: Object as PropType<WorkflowNodeConfig | null>, default: null },
    descriptors: { type: Array as PropType<NodeTypeDescriptor[]>, required: true },
    /** 上游节点（拓扑在前的连线邻居）：变量引用提示 */
    upstream: { type: Array as PropType<Array<{ id: string; outputHint: string }>>, default: () => [] },
    inLoop: { type: Boolean, default: false }
  },
  emits: ["close", "save"],
  setup(props, { emit }) {
    const { t } = useI18n();
    // ---- 节点配置草稿：随选中节点 watch 回填，按字段描述器渲染表单 ----
    const draft = ref<Record<string, any>>({});
    const nodeName = ref("");

    watch(
      () => props.node,
      node => {
        if (!node) return;
        draft.value = { ...(node.config || {}) };
        nodeName.value = node.name || "";
      },
      { immediate: true }
    );

    // ---- 派生：字段描述器 / 可见字段 / 表单赋值 ----
    const descriptor = computed(() => props.descriptors.find(d => d.type === props.node?.type) || null);

    /** showIf 过滤：条件字段显隐 */
    const visibleFields = computed(() =>
      (descriptor.value?.configSchema || []).filter(field => {
        if (!field.showIf) return true;
        return String(draft.value[field.showIf.key]) === String(field.showIf.value);
      })
    );

    const setField = (key: string, value: unknown) => {
      draft.value[key] = value;
    };

    // ---- 保存：回写草稿字段并通知父组件 ----
    const save = () => {
      if (!props.node) return;
      for (const field of visibleFields.value) {
        if (field.required && (draft.value[field.key] === undefined || draft.value[field.key] === "")) {
          message.warning(`「${field.label}」为必填`);
          return;
        }
      }
      emit("save", { ...props.node, name: nodeName.value, config: { ...draft.value } });
      emit("close");
    };

    return () => {
      if (!props.open || !props.node || !descriptor.value) return null;
      return (
        <aside class="node-config-drawer">
          <header class="node-config-drawer__header">
            <h3 class="node-config-drawer__title">{t("workflow.node.cfgTitle", { name: descriptor.value.name })}</h3>
            <Button type="text" size="small" onClick={() => emit("close")}>✕</Button>
          </header>
          <div class="node-config-drawer__body">
            <label class="node-config-drawer__field">
              <span class="node-config-drawer__label">{t("workflow.node.fNodeName")}</span>
              <Input
                v-model={nodeName.value}
                placeholder={descriptor.value.name}
              />
            </label>
            {visibleFields.value.map(field => (
              <NodeField key={field.key} field={field} value={draft.value[field.key]} onChange={(v: unknown) => setField(field.key, v)} />
            ))}
            {(props.upstream.length > 0 || props.inLoop) && (
              <div class="node-config-drawer__vars">
                <div class="node-config-drawer__vars-title">{t("workflow.node.varsTitle")}</div>
                {props.inLoop && (
                  <div class="node-config-drawer__var"><code>{"{{item}}"}</code> {t("workflow.node.varLoop")} / <code>{"{{index}}"}</code> {t("workflow.node.varIdx")}</div>
                )}
                {props.upstream.map(u => (
                  <div key={u.id} class="node-config-drawer__var">
                    <code>{`{{${u.id}.…}}`}</code> {u.outputHint}
                  </div>
                ))}
              </div>
            )}
          </div>
          <footer class="node-config-drawer__footer">
            <Button onClick={() => emit("close")}>{t("core.confirm.cancel")}</Button>
            <Button type="primary" onClick={save}>{t("workflow.node.save")}</Button>
          </footer>
        </aside>
      );
    };
  }
});

const NodeField = defineComponent({
  name: "NodeConfigField",
  props: {
    field: { type: Object as PropType<ConfigField>, required: true },
    value: { type: null as unknown as PropType<any>, default: undefined }
  },
  emits: ["change"],
  setup(props, { emit }) {
    // 控件全部走 @pkg/ui 封装（裸 input/select 不吃主题，暗色下露原生样式）
    return () => (
      <label class="node-config-drawer__field">
        <span class="node-config-drawer__label">
          {props.field.label}
          {props.field.required && <span class="node-config-drawer__required">*</span>}
        </span>
        {props.field.type === "select" ? (
          <Select
            class="node-config-drawer__select"
            modelValue={String(props.value ?? props.field.defaultValue ?? "")}
            onUpdate:modelValue={(v: any) => emit("change", v)}
            options={[{ label: "请选择", value: "" }, ...(props.field.options || [])]}
          />
        ) : props.field.type === "number" ? (
          <Input
            type="number"
            modelValue={String(props.value ?? props.field.defaultValue ?? "")}
            onUpdate:modelValue={(v: string) => emit("change", v)}
            placeholder={props.field.placeholder}
          />
        ) : props.field.type === "boolean" ? (
          <Switch
            checked={!!props.value}
            onChange={(v: any) => emit("change", v)}
          />
        ) : props.field.type === "textarea" || props.field.type === "code" ? (
          <Input
            type="textarea"
            rows={props.field.type === "code" ? 6 : 3}
            modelValue={String(props.value ?? "")}
            onUpdate:modelValue={(v: string) => emit("change", v)}
            placeholder={props.field.placeholder}
          />
        ) : (
          <Input
            modelValue={String(props.value ?? "")}
            onUpdate:modelValue={(v: string) => emit("change", v)}
            placeholder={props.field.placeholder}
          />
        )}
        {props.field.help && <span class="node-config-drawer__help">{props.field.help}</span>}
      </label>
    );
  }
});
