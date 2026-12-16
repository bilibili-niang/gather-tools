/**
 * RunPanel - 运行入参表单 + 触发（2026-10-19）
 * 按 start 节点 inputDefs 动态生成输入项；提交调 runWorkflow 秒回 runId。
 */
import { defineComponent, ref, computed, type PropType } from "vue";
import { Button, Input } from "@pkg/ui";
import { runWorkflow } from "@/api/workflow";
import "./index.scss";
import { useI18n } from "vue-i18n";

export default defineComponent({
  name: "WorkflowRunPanel",
  props: {
    definitionId: { type: Number, required: true },
    inputDefs: { type: Array as PropType<string[]>, required: true }
  },
  emits: ["close", "started"],
  setup(props, { emit }) {
    const { t } = useI18n();
    const values = ref<Record<string, string>>({});
    const running = ref(false);

    const canSubmit = computed(() => props.inputDefs.every(name => (values.value[name] || "").trim() !== ""));

    const submit = async () => {
      if (running.value) return;
      running.value = true;
      try {
        // reqResolve 失败走 reject（响应链无失败 resolve 形态），不存在 else 死分支
        const res = await runWorkflow(props.definitionId, { ...values.value });
        if (res?.isSuccess()) {
          const data = res.getData();
          if (!data) return; // 响应整体无效（success 必带 data）
          emit("started", data.runId);
        }
      } catch {
        // 失败提示由 api 层 runWorkflow 的 reqToast（触发运行失败）统一处理
      } finally {
        running.value = false;
      }
    };

    return () => (
      <div class="workflow-run-panel">
        {props.inputDefs.length === 0 ? (
          <p class="workflow-run-panel__hint">{t("workflow.editor.run.noInput")}</p>
        ) : (
          props.inputDefs.map(name => (
            <label key={name} class="workflow-run-panel__field">
              <span class="workflow-run-panel__label">{name}</span>
              <Input
                type="textarea"
                rows={2}
                modelValue={values.value[name] || ""}
                onUpdate:modelValue={(v: string) => { values.value[name] = v; }}
              />
            </label>
          ))
        )}
        <div class="workflow-run-panel__footer">
          <Button onClick={() => emit("close")}>{t("core.confirm.cancel")}</Button>
          <Button type="primary" loading={running.value} disabled={props.inputDefs.length > 0 && !canSubmit.value} onClick={submit}>
            {t("workflow.editor.run.runBtn")}
          </Button>
        </div>
      </div>
    );
  }
});
