/**
 * 运行历史页（/workflow/runs，2026-10-19）
 * 可带 ?definitionId= 过滤；行点击进运行详情。
 */
import { defineComponent } from "vue";
import { useRouter, useRoute } from "vue-router";
import { Button, Tag, message } from "@pkg/ui";
import { useSearchTable, formatDate } from "@pkg/core";
import { useConfirmAction, assertBatchLimit } from "@/composables/useConfirmAction";
import { useRowSelection } from "@/composables/useRowSelection";
import BatchSelection from "@/views/admin/share/components/BatchSelection";
import { batchDeleteWorkflowRuns } from "@/api/workflow";
import { RUN_STATUS_META } from "@/constants/workflow";
import { fmtMs } from "../utils";
import type { RouteMeta } from "@/router/routeMeta";
import "./index.scss";
import { useI18n } from "vue-i18n";

export const routeMeta: RouteMeta = {
  title: "工作流运行历史",
  order: 2,
  requiresAuth: true,
  role: "admin",
  // 数据列表页锁高：卡片锁到内容区视口，表格内部滚动（筛选/分页常驻）
  fillHeight: true,
};

/** 批量删除单次上限（与资源列表批量操作同口径） */
const BATCH_LIMIT = 500;

export default defineComponent({
  name: "WorkflowRuns",
  setup() {
    // ---- 状态：路由入参（工作流 id 预筛） / 多选 ----
    const { t } = useI18n();
    const router = useRouter();
    const route = useRoute();
    const presetDefinitionId = route.query.definitionId
      ? Number(route.query.definitionId)
      : undefined;

    // 多选批量删除（2026-11-26）：rowSelection 在函数式 table() 内每次渲染重建取最新值（§17.3）
    const { selectedRowKeys, makeRowSelection, clearSelection } = useRowSelection();

    // ---- 批量删除：勾选校验 + 上限 + 二次确认 ----
    // 批量真删除（含步骤日志；运行中的由后端跳过）。refresh 在闭包内延迟解析，点击时已初始化（report 页同模式）
    const openBatchDeleteModal = () => {
      const ids = selectedRowKeys.value.map(Number);
      if (!ids.length) {
        message.warning("请先勾选要删除的运行记录");
        return;
      }
      if (!assertBatchLimit(ids, BATCH_LIMIT, "删除")) return;
      useConfirmAction({
        title: "批量删除运行记录",
        width: 480,
        content: () => (
          <p class="workflow-runs__delete-tip">
            {t("workflow.editor.runs.delTip1", { n: ids.length })}
            {t("workflow.editor.runs.delTip2")}
          </p>
        ),
        confirmText: "真删除",
        onConfirm: async () => {
          const res = await batchDeleteWorkflowRuns(ids);
          if (res?.isSuccess()) {
            const data = res.getData();
            message.success(
              `已删除 ${data?.deleted ?? 0} 条` +
                (data?.stepsDeleted ? `（含 ${data.stepsDeleted} 条步骤日志）` : "") +
                (data?.skippedRunning ? `，跳过运行中 ${data.skippedRunning} 条` : "")
            );
          }
          refresh();
          clearSelection();
        },
      });
    };

    // ---- 批量工具条（函数式插槽：选中计数随 ref 响应更新） ----
    const renderToolbar = () => (
      <div class="workflow-runs__batch-bar">
        {selectedRowKeys.value.length > 0 && (
          <BatchSelection count={selectedRowKeys.value.length} onClear={clearSelection}>
            <Button danger onClick={openBatchDeleteModal}>
              {t("workflow.editor.runs.batchDel")}
            </Button>
          </BatchSelection>
        )}
      </div>
    );

    // ---- 列表：工作流 id / 状态筛选 + 列定义 + 行内跳转详情 ----
    const { Table, refresh } = useSearchTable({
      key: "workflow-run-list",
      className: "workflow-runs",
      requestURL: "/api/workflow/run/list",
      filter: {
        list: [
          {
            key: "definitionId",
            label: "工作流 id",
            type: "input",
            fixed: true,
            flex: 4,
          },
          {
            key: "status",
            label: "状态",
            type: "select",
            fixed: true,
            flex: 4,
            config: {
              options: [
                { value: "", label: "全部" },
                { value: "running", label: "运行中" },
                { value: "success", label: "成功" },
                { value: "failed", label: "失败" },
                { value: "cancelled", label: "已取消" },
              ],
            },
          },
        ],
      },
      onInterceptRequest: (params: any) => ({
        current: params.current,
        size: params.size,
        definitionId: params.definitionId || presetDefinitionId,
        status: params.status || undefined,
      }),
      table: () => ({
        rowSelection: makeRowSelection(),
        rowClassName: (record: any) =>
          record.status === "failed" ? "workflow-runs__row-failed" : "",
        columns: [
          { dataIndex: "id", title: "运行 id", width: 90 },
          { dataIndex: "definitionName", title: "工作流", minWidth: 180 },
          {
            dataIndex: "status",
            title: "状态",
            width: 100,
            customRender: ({ text }: any) => {
              const meta = RUN_STATUS_META[text] || {
                label: text,
                color: "default",
              };
              return <Tag color={meta.color}>{meta.label}</Tag>;
            },
          },
          {
            dataIndex: "totalDurationMs",
            title: "耗时",
            width: 100,
            customRender: ({ text }: any) => fmtMs(text),
          },
          {
            dataIndex: "error",
            title: "错误",
            minWidth: 220,
            ellipsis: true,
            customRender: ({ text }: any) => text || "-",
          },
          {
            dataIndex: "createdAt",
            title: "触发时间",
            width: 170,
            customRender: ({ text }: any) => formatDate(text) || "-",
          },
          {
            dataIndex: "actions",
            title: "操作",
            width: 100,
            customRender: ({ record }: any) => (
              <a
                class="workflow-runs__link"
                onClick={() =>
                  void router.push({
                    path: "/workflow/run-detail",
                    query: { runId: String(record.id) },
                  })
                }
              >
                {t("workflow.editor.runs.viewDetail")}
              </a>
            ),
          },
        ],
      }),
    }, { toolbar: renderToolbar });

    return () => (
      <div class="workflow-runs">
        <Table />
      </div>
    );
  },
});
