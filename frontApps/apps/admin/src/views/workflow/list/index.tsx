/**
 * 工作流列表页（/workflow，2026-10-19）
 * useSearchTable 列表 + 操作列（编辑/运行/历史/删除）；运行弹窗按 start 节点 inputDefs 动态出参表单。
 */
import { defineComponent, ref } from "vue";
import { useRouter } from "vue-router";
import { Button, Tag } from "@pkg/ui";
import { useSearchTable, useTableAction, useModal, formatDate } from "@pkg/core";
import { commonDelete } from "@pkg/utils";
import {
  listWorkflowDefinitions,
  deleteWorkflow,
  runWorkflow,
  getWorkflowDetail,
  type WorkflowDefinitionRow
} from "@/api/workflow";
import { RUN_STATUS_META } from "@/constants/workflow";
import { fmtMs } from "../utils";
import type { RouteMeta } from "@/router/routeMeta";
import RunPanel from "../components/RunPanel";
import WorkflowRunModal from "../components/WorkflowRunModal";
import WorkflowRunsModal from "../components/WorkflowRunsModal";
import "./index.scss";
import { useI18n } from "vue-i18n";

export const routeMeta: RouteMeta = {
  title: "我的工作流",
  order: 1,
  icon: "Workflow",
  requiresAuth: true,
  role: "admin",
  fillHeight: true
};

export default defineComponent({
  name: "WorkflowList",
  setup() {
    // ---- 状态与列表刷新句柄 ----
    const { t } = useI18n();
    const router = useRouter();
    let tableRefresh: (() => void) | null = null;

    // ---- 页面跳转：编辑页 / 运行历史弹窗 ----
    const goEdit = (row: { id?: number }) => {
      void router.push(row.id ? { path: "/workflow/edit", query: { id: String(row.id) } } : { path: "/workflow/edit" });
    };

    // 弹窗化（用户诉求：详情/运行效果不跳页）
    const runsModalDef = ref<{ id: number; name: string } | null>(null);
    const runModalRunId = ref<number | null>(null);
    const goRuns = (row: WorkflowDefinitionRow) => {
      runsModalDef.value = { id: row.id, name: row.name };
    };

    const handleDelete = (row: WorkflowDefinitionRow) => {
      // commonDelete：确认 + 提示 + 刷新统一（原实现 res?.success 判定在 ResponseChain 上
      // 恒为 undefined，成功提示与列表刷新从不生效，此处一并修复）
      commonDelete(
        {
          name: row.name,
          id: row.id,
          tip: '删除工作流',
          successMsg: '', // 成功提示由 api 层 reqToast（工作流已删除）统一弹出，置空防双弹
          customContent: (r: { name: string }) => (
            <>{t("workflow.editor.list.delConfirm", { name: r.name })}</>
          )
        },
        deleteWorkflow,
        () => tableRefresh?.()
      );
    };

    // ---- 运行弹窗：按 start 节点 inputDefs 动态生成入参表单 ----
    let runModal: { close?: () => void } | null = null;
    const handleRun = async (row: WorkflowDefinitionRow) => {
      // api 层已挂 reqToast：失败 toast + resolve(null)，此处只做流程退出
      const res = await getWorkflowDetail(row.id);
      if (!res?.isSuccess()) return;
      const definition = res.getData();
      if (!definition) return; // 响应整体无效（success 必带 data）
      const startNode = definition.nodes.find(n => n.type === "start");
      const inputDefs = String(startNode?.config?.inputDefs || "")
        .split("\n")
        .map((s: string) => s.trim())
        .filter(Boolean);
      runModal = useModal({
        title: `运行「${row.name}」`,
        width: 480,
        // 不能与 WorkflowRunModal 组件容器类 .workflow-run-modal 撞名（其全局 scss 的 width/max-height 会串到本输入弹窗）
        rootClassName: "workflow-run-input-modal",
        content: () => (
          <RunPanel
            inputDefs={inputDefs}
            onClose={() => runModal?.close?.()}
            onStarted={async (runId: number) => {
              // 成功提示由 api 层 runWorkflow 的 reqToast（已触发运行）弹出，此处不重复提示
              runModal?.close?.();
              void router.push({ path: "/workflow/run-detail", query: { runId: String(runId) } });
            }}
            definitionId={row.id}
          />
        )
      });
    };

    // ---- 列表：名称筛选 + 列定义 + 操作列（编辑/运行/历史/删除） ----
    const { Table, refresh } = useSearchTable({
      key: "workflow-definition-list",
      className: "workflow-list",
      requestURL: "/api/workflow/list",
      toolbar: (
        <Button type="primary" onClick={() => goEdit({})}>
          {t("workflow.editor.list.newFlow")}
        </Button>
      ),
      filter: {
        list: [{ key: "keyword", label: "名称", type: "input", fixed: true, flex: 4 }]
      },
      onInterceptRequest: (params: any) => ({
        current: params.current,
        size: params.size,
        keyword: params.keyword || undefined
      }),
      table: () => ({
        columns: [
          { dataIndex: "name", title: "名称", minWidth: 180 },
          { dataIndex: "description", title: "描述", minWidth: 200, ellipsis: true },
          {
            dataIndex: "nodes",
            title: "节点数",
            width: 90,
            customRender: ({ record }: any) => record.nodes?.length ?? 0
          },
          {
            dataIndex: "lastRun",
            title: "最近运行效果",
            minWidth: 200,
            customRender: ({ record }: any) => {
              const last = record.lastRun as
                | { runId: number; status: string; totalDurationMs: number | null; error: string | null; createdAt: string }
                | null
                | undefined;
              if (!last) return <span class="workflow-list__never-run">{t("workflow.editor.list.neverRun")}</span>;
              const meta = RUN_STATUS_META[last.status] || { label: last.status, color: "default" };
              const dur = last.totalDurationMs === null || last.totalDurationMs === undefined
                ? ""
                : ` ${fmtMs(last.totalDurationMs)}`;
              return (
                <span
                  class="workflow-list__last-run"
                  onClick={() => { runModalRunId.value = last.runId; }}
                  title={last.error || `运行 #${last.runId}`}
                >
                  <Tag color={meta.color}>{meta.label}</Tag>
                  <span>#{last.runId}{dur}</span>
                </span>
              );
            }
          },
          {
            dataIndex: "enabled",
            title: "状态",
            width: 90,
            customRender: ({ text }: any) => (
              <Tag color={text ? "success" : "default"}>{text ? "启用" : "停用"}</Tag>
            )
          },
          {
            dataIndex: "updatedAt",
            title: "更新时间",
            width: 170,
            customRender: ({ text }: any) => formatDate(text) || "-"
          },
          {
            dataIndex: "actions",
            title: "操作",
            width: 240,
            fixed: "right" as const,
            customRender: ({ record }: any) =>
              useTableAction({
                list: [
                  { title: "编辑", onClick: () => goEdit(record) },
                  { title: "运行", onClick: () => handleRun(record) },
                  { title: "历史", onClick: () => goRuns(record) },
                  { title: "删除", type: "danger", onClick: () => handleDelete(record) }
                ]
              })
          }
        ]
      })
    });
    tableRefresh = refresh;

    // ---- 渲染：表格 + 运行历史弹窗 + 运行详情弹窗 ----
    return () => (
      <div class="workflow-list-page">
        <Table />
        {runsModalDef.value && (
          <WorkflowRunsModal
            definitionId={runsModalDef.value.id}
            definitionName={runsModalDef.value.name}
            onClose={() => { runsModalDef.value = null; tableRefresh?.(); }}
          />
        )}
        {runModalRunId.value !== null && (
          <WorkflowRunModal runId={runModalRunId.value} onClose={() => { runModalRunId.value = null; tableRefresh?.(); }} />
        )}
      </div>
    );
  }
});
