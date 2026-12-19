/**
 * 邮件模板库（/workflow/templates，2026-10-19 S8）
 * 简单标准 CRUD：useCrud（新建/编辑表单弹窗）+ useSearchTable（use-crud-form 分级规则①）
 * + 沙箱预览（iframe sandbox：AI 生成 HTML 不插 DOM，防存储型 XSS）。
 */
import { defineComponent } from "vue";
import { useCrud, useSearchTable, useTableAction, useModal, formatDate } from "@pkg/core";
import { commonDelete, bridgeT } from "@pkg/utils";
import { Button } from "@pkg/ui";
import {
  createEmailTemplateSilent,
  updateEmailTemplateSilent,
  deleteEmailTemplate,
  type EmailTemplateRow
} from "@/api/workflow";
import type { RouteMeta } from "@/router/routeMeta";
import "./index.scss";

export const routeMeta: RouteMeta = {
  title: "邮件模板库",
  order: 3,
  requiresAuth: true,
  role: "admin",
  fillHeight: true
};

/** useCrud 表单值：variables 表单态为「名称|说明」行文本，提交/回显时与数组互转 */
interface EmailTemplateFormValue {
  id?: number;
  name: string;
  subjectTpl: string;
  bodyTpl: string;
  variables: string;
  source: EmailTemplateRow["source"];
}

/** 行文本 → 变量数组（与原 TemplateEditor 解析逐字符一致：\n 分行、滤空行、按 | 取前两段、两侧 trim） */
const parseVariables = (text: string): EmailTemplateRow["variables"] =>
  text
    .split("\n")
    .filter(Boolean)
    .map(line => {
      const [name, description] = line.split("|");
      return { name: name.trim(), description: (description || "").trim() };
    });

/** 变量数组 → 行文本（与原 TemplateEditor 回显逐字符一致：`名称|说明` 以 \n 连接） */
const serializeVariables = (variables: EmailTemplateRow["variables"]): string =>
  (variables || []).map(v => `${v.name}|${v.description || ""}`).join("\n");

/** 行数据 → 表单值（variables 数组转行文本回显） */
const toFormValue = (row: EmailTemplateRow): EmailTemplateFormValue => ({
  id: row.id,
  name: row.name,
  subjectTpl: row.subjectTpl,
  bodyTpl: row.bodyTpl,
  variables: serializeVariables(row.variables),
  source: row.source
});

/**
 * useCrud 契约对齐说明：useCrud 的成功判定是 envelope 形态（res.code === 200，useCrud.tsx），
 * 且 onOk 的 promise resolve 即关窗、reject 即保窗（useSchemaFormModal）。因此 onCreate/onUpdate
 * 走 Silent 变体 api（不挂 reqToast）：await 时失败 reject 冒泡 → useCrud 统一弹错且弹窗不关；
 * 成功转 { code: 200, msg } envelope → useCrud 单次成功提示，无双弹。
 */

export default defineComponent({
  name: "WorkflowTemplates",
  setup() {
    // ---- CRUD 编排：新建/编辑表单弹窗 + 列表刷新句柄（useCrud）----
    let tableRefresh: (() => void) | null = null;

    // useCrud 必须先于 useSearchTable 声明（toolbar / 操作列闭包引用 onCreate / onUpdate）
    const { onCreate, onUpdate } = useCrud<EmailTemplateFormValue>({
      title: "模板",
      width: 640,
      defaultValue: () => ({
        name: "",
        subjectTpl: "",
        bodyTpl: "",
        variables: "",
        source: "manual"
      }),
      schema: {
        type: "object",
        properties: {
          name: {
            title: "名称",
            type: "string",
            required: true,
            config: { placeholder: "模板名称" }
          },
          subjectTpl: {
            title: "主题模板（支持 {{变量}}）",
            type: "string",
            required: true
          },
          bodyTpl: {
            title: "正文 HTML",
            type: "string",
            required: true,
            widget: "textarea"
          },
          variables: {
            title: "变量清单（每行一个：名称|说明）",
            type: "string",
            required: false,
            widget: "textarea",
            config: { placeholder: "每行一条：名称|说明" }
          }
        }
      },
      onCreate: async (value) => {
        const res = await createEmailTemplateSilent({
          name: value.name,
          subjectTpl: value.subjectTpl,
          bodyTpl: value.bodyTpl,
          variables: parseVariables(value.variables),
          source: "manual"
        });
        return { code: 200, msg: "模板已创建", data: res.getData() };
      },
      onCreateSuccess: () => refresh(),
      onUpdate: async (value) => {
        const res = await updateEmailTemplateSilent({
          id: value.id!,
          name: value.name,
          subjectTpl: value.subjectTpl,
          bodyTpl: value.bodyTpl,
          variables: parseVariables(value.variables),
          // 来源列直接渲染 source，编辑必须回传，防 AI 生成模板被改写为「手动」
          source: value.source
        });
        return { code: 200, msg: "模板已保存", data: res.getData() };
      },
      onUpdateSuccess: () => refresh()
    });

    // ---- 行操作：删除 / 邮件 HTML 预览弹窗 ----
    const handleDelete = (row: EmailTemplateRow) => {
      // commonDelete：确认 + 提示 + 刷新统一（原 res?.success 在 ResponseChain 上恒 undefined，
      // 成功提示与刷新从未生效，一并修复）
      commonDelete(
        {
          name: row.name,
          id: row.id,
          tip: '删除模板',
          successMsg: '' // 成功提示由 api 层 reqToast（模板已删除）统一弹出，置空防双弹
        },
        deleteEmailTemplate,
        () => tableRefresh?.()
      );
    };

    /** 示例数据渲染（iframe srcdoc + sandbox） */
    const previewHtmlFor = (row: EmailTemplateRow) => {
      const scope: Record<string, string> = {};
      for (const v of row.variables || []) scope[v.name] = `<示例:${v.name}>`;
      return row.bodyTpl.replace(/\{\{(\w+)\}\}/g, (_, name) => scope[name] ?? `{{${name}}}`);
    };

    const openPreview = (row: EmailTemplateRow) => {
      useModal({
        title: `预览 · ${row.name}`,
        width: 760,
        rootClassName: "workflow-templates-preview-modal",
        footer: null,
        content: () => (
          // sandbox 无 allow-same-origin：AI 生成 HTML 隔离渲染，不进本页 DOM（防存储型 XSS）
          <iframe class="workflow-templates__frame" sandbox="" srcdoc={previewHtmlFor(row)} />
        )
      });
    };

    // ---- 表格装配 / 主渲染 ----
    const { Table, refresh } = useSearchTable({
      key: "workflow-email-template-list",
      className: "workflow-templates",
      requestURL: "/api/workflow/template/list",
      toolbar: <Button type="primary" onClick={() => onCreate()}>{bridgeT("workflow.editor.templates.newTpl")}</Button>,
      table: () => ({
        columns: [
          { dataIndex: "name", title: "名称", minWidth: 180 },
          { dataIndex: "subjectTpl", title: "主题模板", minWidth: 240, ellipsis: true },
          {
            dataIndex: "source",
            title: "来源",
            width: 90,
            customRender: ({ text }: any) => (text === "ai" ? "AI 生成" : "手动")
          },
          {
            dataIndex: "variables",
            title: "变量数",
            width: 90,
            customRender: ({ record }: any) => record.variables?.length ?? 0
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
            width: 220,
            customRender: ({ record }: any) =>
              useTableAction({
                list: [
                  { title: "预览", onClick: () => openPreview(record) },
                  { title: "编辑", onClick: () => onUpdate(toFormValue(record)) },
                  { title: "删除", type: "danger", onClick: () => handleDelete(record) }
                ]
              })
          }
        ]
      })
    });
    tableRefresh = refresh;

    return () => (
      <div class="workflow-templates">
        <Table />
      </div>
    );
  }
});
