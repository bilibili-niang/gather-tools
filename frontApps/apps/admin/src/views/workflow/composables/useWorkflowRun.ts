/**
 * useWorkflowRun - 运行实时状态（2026-10-19 S7）
 * 数据源：初次拉 run detail（含落库 steps）→ running 则订阅 WS workflow:run:<runId> 续播。
 * 事件模型（§17.9 无重放）：node_start/node_end 维护 liveSteps；llm_delta 追加流式区；
 * 安全超时 + 轮询兜底对齐终态（§17.2 惯例）。WS 推送失败不影响事实源（落库）。
 */
import { ref, watch, onScopeDispose, type Ref } from "vue";
import { message } from "@pkg/ui";
import { realtimeClient, type RealtimeEvent } from "@/services/realtimeClient";
import {
  getWorkflowRunDetail,
  cancelWorkflowRun,
  type WorkflowRunDetail,
  type WorkflowRunStepRow
} from "@/api/workflow";
import type { WorkflowWsEvent } from "@/constants/workflow";

export const useWorkflowRun = (runId: Ref<number>) => {
  const run = ref<WorkflowRunDetail | null>(null);
  const loading = ref(false);
  /** 详情加载失败态：与 run=null（运行不存在）区分，避免加载失败被误显为不存在 */
  const loadError = ref(false);
  const liveDelta = ref<{ nodeId: string; text: string } | null>(null);

  let unsubscribe: (() => void) | null = null;
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  const clearTimers = () => {
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (pollTimer) clearInterval(pollTimer);
    timeoutTimer = null;
    pollTimer = null;
  };

  const teardown = () => {
    unsubscribe?.();
    unsubscribe = null;
    clearTimers();
  };

  const dispose = () => {
    disposed = true;
    teardown();
  };

  /** 事件 → liveSteps 更新（就地改 run.steps，复用 RunStepTimeline 渲染） */
  const applyEvent = (event: WorkflowWsEvent) => {
    const current = run.value;
    if (!current) return;
    const steps = current.steps as WorkflowRunStepRow[];
    if (event.type === "node_start") {
      steps.push({
        id: 0,
        runId: current.id,
        nodeId: event.nodeId!,
        nodeType: event.nodeType || "",
        nodeName: event.nodeName || event.nodeId!,
        status: "running",
        input: null,
        output: null,
        error: null,
        usage: null,
        durationMs: null,
        startedAt: new Date().toISOString(),
        endedAt: null
      });
      if (event.nodeType === "llm") liveDelta.value = { nodeId: event.nodeId!, text: "" };
    } else if (event.type === "llm_delta") {
      // 惰性初始化：订阅可能晚于 node_start（快启动竞态），首个 delta 直接建流式区
      if (!liveDelta.value || liveDelta.value.nodeId !== event.nodeId) {
        liveDelta.value = { nodeId: event.nodeId!, text: "" };
      }
      liveDelta.value = { nodeId: event.nodeId!, text: liveDelta.value.text + (event.delta || "") };
    } else if (event.type === "node_end") {
      const step = [...steps].reverse().find(s => s.nodeId === event.nodeId && s.status === "running");
      if (step) {
        step.status = (event.status as WorkflowRunStepRow["status"]) || "success";
        step.output = event.output ?? null;
        step.error = event.error ?? null;
        step.usage = event.usage ?? null;
        step.durationMs = event.durationMs ?? null;
        step.endedAt = new Date().toISOString();
      }
      // node_end 的 status 契约为终态联合（WorkflowWsEvent），命中即收起流式区
      if (liveDelta.value?.nodeId === event.nodeId) {
        // 结束后把全文并入 step 输出展示，流式区收起
        liveDelta.value = null;
      }
    } else if (event.type === "run_end") {
      current.status = (event.status as WorkflowRunDetail["status"]) || current.status;
      current.totalDurationMs = event.totalDurationMs ?? current.totalDurationMs;
      current.error = event.error ?? current.error;
      liveDelta.value = null;
      teardown();
      // 终态后拉一次权威数据对齐（事件可能丢）
      void load(false);
    }
  };

  const subscribeLive = () => {
    teardown();
    const key = `workflow:run:${runId.value}`;
    // WS 收到的是 RealtimeEvent 信封（type 恒为 'event'），payload 在 data 里；
    // 与 useShareAsyncJob / pan-crawl 等订阅者一致取 event.data，勿把整个信封当 payload。
    unsubscribe = realtimeClient.subscribe(key, (event: RealtimeEvent<WorkflowWsEvent>) => {
      applyEvent(event.data);
    });
    // WS 无重放（§17.9）：快工作流可能在订阅建立前已发完事件——订阅期间 2.5s 轻量轮询
    // 以落库为事实源对齐（§13 读写分离），WS 到达时实时加速；终态在 load 内自动 teardown
    pollTimer = setInterval(() => {
      if (run.value?.status !== "running") {
        clearTimers();
        return;
      }
      void load(false);
    }, 2500);
    // 安全超时：节点数 × 30s + 60s 缓冲，超时停止轮询并提示（§17.2）
    const stepCount = run.value?.definitionSnapshot?.nodes?.length || 5;
    const estimate = stepCount * 30_000 + 60_000;
    timeoutTimer = setTimeout(() => {
      if (run.value?.status !== "running") return;
      message.info("运行超时未收到实时事件，请稍后刷新查看结果");
      clearTimers();
    }, estimate);
  };

  const load = async (subscribe: boolean) => {
    if (disposed) return;
    loading.value = true;
    try {
      const res = await getWorkflowRunDetail(runId.value);
      if (res?.isSuccess()) {
        const data = res.getData();
        if (!data) return; // 响应整体无效（success 必带 data），run 保持现值不误写 null
        run.value = data;
        loadError.value = false;
        if (subscribe && data.status === "running") subscribeLive();
        else if (data.status !== "running") teardown();
      }
    } catch {
      // reqResolve 失败 reject：置错误态并给用户可见提示，run 保持 null 不再吞错；
      // 仅首次失败提示——2.5s 轮询期间持续失败不重复刷屏
      if (!loadError.value) message.error("运行详情加载失败");
      loadError.value = true;
    } finally {
      loading.value = false;
    }
  };

  const cancelRunning = async () => {
    try {
      const res = await cancelWorkflowRun(runId.value);
      if (res?.isSuccess()) {
        const data = res.getData();
        if (!data) return; // 响应整体无效（success 必带 data）
        message.success(data.cancelled ? "已取消" : "运行不在进行中");
        await load(false);
      }
    } catch {
      message.error("取消运行失败");
    }
  };

  watch(runId, id => {
    if (id) void load(true);
  }, { immediate: true });

  onScopeDispose(dispose);

  return { run, loading, loadError, liveDelta, cancelRunning, dispose };
};
