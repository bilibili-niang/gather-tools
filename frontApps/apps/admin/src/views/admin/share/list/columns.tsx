/**
 * Admin Share List - 表格列配置工厂
 *
 * 自 index.tsx 拆出（纯移动）：12 列 customRender 原样迁移，BEM 类名与注释随行。
 * 4 个响应源（isMobileViewport/resourceTagOptions/resourceTagIds/platformColumnFilterOptions）
 * 与行内 handler 全部经 deps 注入，本文件不直接 import 页面级 ref。
 * 调用方在 table: () => ({...}) 函数式配置内每渲染求值调用本工厂，
 * 保持原「每次渲染生成纯对象」的响应性语义（列宽/filters/选中态随 ref 与 reactive 数组实时更新）。
 */
import type { Ref } from "vue";
import { Button, Tag } from "@pkg/ui";
import { formatDate } from "@pkg/core";
import { copyText } from "@pkg/utils";
import ShareResourceActions from "@/components/ShareResourceActions";
import {
  PLATFORM_TAG_LABEL,
  SOURCE_TYPE_TAG_LABEL,
  SOURCE_TYPE_TAG_OPTIONS,
  SHARE_STATUS_TAG_LABEL,
  SHARE_STATUS_TAG_OPTIONS,
  LINK_STATUS_TAG_LABEL,
  LINK_STATUS_TAG_OPTIONS,
  AI_REVIEW_STATUS_TAG_OPTIONS,
  AI_REVIEW_STATUS_TAG_LABEL,
  META_MATCH_STATUS_TAG_OPTIONS,
  META_MATCH_STATUS_TAG_LABEL,
} from "@/constants/share";
import { tagText, translateOptions } from "@/constants/share";
import type { ShareItem } from "@/api/share";
import {
  CODE_STATUS_FILTER_OPTIONS,
  deriveCodeStatus,
  toColumnFilters,
} from "./constants";

interface TableColumnsDeps {
  /** i18n 翻译函数（页面 setup 捕获，工厂在 table: () => (...) 渲染期求值） */
  t: (key: string, params?: Record<string, unknown>) => string;
  /** 移动端视口（matchMedia 同步；标题列固定左侧/宽度收窄） */
  isMobileViewport: Ref<boolean>;
  /** 「类型」列头筛选选项（reactive 数组，异步拉取后 push 动态更新） */
  resourceTagOptions: any[];
  /** 资源分类标签 id 集合（tags 列只展示"资源分类"类型下的标签） */
  resourceTagIds: Ref<Set<string>>;
  /** 「平台」列头筛选选项（reactive 数组，接口拉取成功后重置 push） */
  platformColumnFilterOptions: any[];
  /** 列表刷新（useSearchTable 产出） */
  refresh: () => void;
  /** 行内：详情 */
  handleViewDetail: (record: ShareItem) => Promise<void>;
  /** 行内：还原（软删行） */
  handleRestore: (record: any) => Promise<void>;
  /** 行内：硬删除（软删行） */
  handleHardDelete: (record: any) => void;
}

export const useTableColumns = (deps: TableColumnsDeps) => {
  const {
    t,
    isMobileViewport,
    resourceTagOptions,
    resourceTagIds,
    platformColumnFilterOptions,
    refresh,
    handleViewDetail,
    handleRestore,
    handleHardDelete,
  } = deps;

  // ---- 列定义：资源身份（标题固定列 / 平台 / 资源码 / 分类标签 / 来源）----
  return [
    // 固定宽 + ellipsis：长标题截断悬停显示（tableLayout fixed 下等比缩放，不按内容拉伸）；
    // 移动端横滚时标题固定左侧保持行上下文，宽度同步收窄（2026-10-09 移动端展示优化）
    {
      dataIndex: "title",
      title: t("shareAdmin.col.title"),
      width: isMobileViewport.value ? 150 : 260,
      fixed: isMobileViewport.value ? "left" : undefined,
      ellipsis: true,
    },
    {
      dataIndex: "platform",
      title: t("shareAdmin.col.platform"),
      width: 100,
      filters: toColumnFilters(translateOptions(platformColumnFilterOptions, t)),
      filterMultiple: false,
      customRender: ({ text }: any) => {
        const conf = PLATFORM_TAG_LABEL[text as string];
        return conf ? (
          <Tag color={conf.color} size="small">
            {tagText(conf, t)}
          </Tag>
        ) : (
          text || "-"
        );
      },
    },
    {
      dataIndex: "extractCode",
      // 列头过滤走派生态 codeStatus（columnKey 决定过滤参数名）
      key: "codeStatus",
      title: t("shareAdmin.col.extractCode"),
      width: 130,
      filters: toColumnFilters(CODE_STATUS_FILTER_OPTIONS, t),
      filterMultiple: false,
      customRender: ({ record }: any) => {
        const status = deriveCodeStatus(record);
        if (record.extractCode) {
          return (
            <span class="admin-share-code-cell">
              <span class="admin-share-code-cell__code">
                {status.label}
              </span>
              <Button
                type="link"
                size="small"
                onClick={() => copyText(record.extractCode!, t("shareAdmin.code.copied"))}
              >
                {t("shareAdmin.action.copy")}
              </Button>
            </span>
          );
        }
        return (
          <Tag color={status.color} size="small">
            {status.label ?? (status.labelKey ? t(status.labelKey) : "")}
          </Tag>
        );
      },
    },
    {
      dataIndex: "tags",
      title: t("shareAdmin.col.type"),
      width: 120,
      filters: toColumnFilters(resourceTagOptions),
      filterMultiple: false,
      customRender: ({ record }: any) => {
        // 只展示"资源分类"类型下的标签（tmdb 的科幻/动作等 genre 不在此列）
        const typeTags = (record.tags ?? []).filter((t: any) =>
          resourceTagIds.value.has(t.id),
        );
        if (!typeTags.length) return "-";
        return (
          <span>
            {typeTags.map((t: any) => (
              <Tag key={t.id} color="blue" size="small">
                {t.name}
              </Tag>
            ))}
          </span>
        );
      },
    },
    {
      dataIndex: "sourceType",
      title: t("shareAdmin.col.source"),
      width: 80,
      filters: toColumnFilters(
        translateOptions(SOURCE_TYPE_TAG_OPTIONS.filter((o) => o.value !== "all"), t),
      ),
      filterMultiple: false,
      customRender: ({ text }: any) => {
        const conf = SOURCE_TYPE_TAG_LABEL[text] || {
          label: text || "-",
          color: "default",
        };
        return (
          <Tag color={conf.color} size="small">
            {tagText(conf, t)}
          </Tag>
        );
      },
    },
    {
      // ---- 列定义：收录与热度（收录时间默认降序 / 浏览量）----
      // 收录时间（入库 createdAt）：默认排序即该列降序（index.tsx defaultDescs），表头可切换升降；
      // 2026-12-10 从操作列前移到来源之后——原位置在横向滚动区外，用户反馈"看不到该列"
      dataIndex: "createdAt",
      key: "createdAt",
      title: t("shareAdmin.col.createdAt"),
      width: 160,
      sorter: true,
      customRender: ({ text }: any) => formatDate(text) || "-",
    },
    { dataIndex: "viewCount", title: t("shareAdmin.col.viewCount"), width: 80, sorter: true },
    {
      // ---- 列定义：状态档（资源状态 / 链接检测 / 文件树 / AI 审核 / 匹配状态）----
      dataIndex: "status",
      title: t("shareAdmin.col.status"),
      width: 100,
      filters: toColumnFilters(translateOptions(SHARE_STATUS_TAG_OPTIONS, t)),
      filterMultiple: false,
      customRender: ({ record, text }: any) => {
        // 0929：软删行（deletedAt 非空）优先显示「已删除」徽章；还原走操作列
        if (record.deletedAt) return <Tag size="small">{t("shareAdmin.deleted")}</Tag>;
        const conf = SHARE_STATUS_TAG_LABEL[text as number];
        return conf ? (
          <Tag color={conf.color} size="small">
            {tagText(conf, t)}
          </Tag>
        ) : (
          "-"
        );
      },
    },
    {
      dataIndex: "linkStatus",
      title: t("shareAdmin.col.linkStatus"),
      width: 100,
      filters: toColumnFilters(translateOptions(LINK_STATUS_TAG_OPTIONS, t)),
      filterMultiple: false,
      customRender: ({ text }: any) => {
        const conf = LINK_STATUS_TAG_LABEL[text as number];
        return conf ? (
          <Tag color={conf.color} size="small">
            {tagText(conf, t)}
          </Tag>
        ) : (
          "-"
        );
      },
    },
    {
      // 是否有文件树（hasTree 生成列布尔投影；与提取码「免码」判定同源口径）
      dataIndex: "hasTree",
      title: t("shareAdmin.col.tree"),
      width: 90,
      filters: toColumnFilters([
        { label: t("shareAdmin.tree.withTree"), value: "true" },
        { label: t("shareAdmin.tree.withoutTree"), value: "false" },
      ], t),
      filterMultiple: false,
      customRender: ({ record }: any) =>
        record.hasTree ? (
          <Tag color="green" size="small">
            {t("shareAdmin.tree.has")}
          </Tag>
        ) : (
          <Tag size="small">{t("shareAdmin.tree.none")}</Tag>
        ),
    },
    {
      dataIndex: "aiReviewStatus",
      title: t("shareAdmin.col.aiReview"),
      width: 110,
      filters: toColumnFilters(
        translateOptions(AI_REVIEW_STATUS_TAG_OPTIONS.filter((o) => o.value !== ""), t),
      ),
      filterMultiple: false,
      customRender: ({ record }: any) => {
        const status = record.aiReviewStatus as
          string | null | undefined;
        if (!status) return <Tag size="small">{t("shareAdmin.ai.unreviewed")}</Tag>;
        const conf = AI_REVIEW_STATUS_TAG_LABEL[status];
        if (!conf) return <Tag size="small">{status}</Tag>;
        const result = record.aiReviewResult as
          Record<string, any> | null | undefined;
        // hover 摘要：内容类型/误匹配作品数（2026-10-04 列表瘦载荷：后端只投影 kind +
        // rejectedWorksCount，完整审计 JSON 不再随列表下发）
        const parts: string[] = [];
        if (result?.kind) parts.push(t("shareAdmin.ai.kind", { kind: result.kind }));
        if (result?.rejectedWorksCount)
          parts.push(t("shareAdmin.ai.rejected", { n: result.rejectedWorksCount }));
        return (
          <Tag
            color={conf.color}
            size="small"
            title={parts.join(" · ")}
          >
            {tagText(conf, t)}
          </Tag>
        );
      },
    },
    {
      dataIndex: "metaMatchStatus",
      title: t("shareAdmin.col.metaMatch"),
      width: 100,
      filters: toColumnFilters(translateOptions(META_MATCH_STATUS_TAG_OPTIONS, t)),
      filterMultiple: false,
      customRender: ({ text }: any) => {
        const conf = META_MATCH_STATUS_TAG_LABEL[text as string];
        return conf ? (
          <Tag color={conf.color} size="small">
            {tagText(conf, t)}
          </Tag>
        ) : (
          "-"
        );
      },
    },
    {
      // ---- 列定义：操作列（详情 / 还原 / 硬删除，移动端收窄）----
      dataIndex: "actions",
      title: t("shareAdmin.col.actions"),
      width: 150,
      fixed: "right",
      customRender: ({ record }: any) => (
        <div class="share-list-row-actions">
          <Button size="small" onClick={() => handleViewDetail(record)}>
            {t("shareAdmin.action.detail")}
          </Button>
          {/* 2026-10-06 操作组与详情页同步：正常行内嵌 ShareResourceActions（检测/刷树/上下架/刮削/
            手动匹配/AI 识别/编辑标签/恢复/删除 全量，WS 进度内建）；软删行（deletedAt 非空）组件
            不覆盖软删态——维持原「还原+硬删除」（adminRestore 清 deletedAt 复位上架） */}
          {record.deletedAt ? (
            <span class="share-list-row-actions__purged">
              <Button
                size="small"
                type="primary"
                onClick={() => handleRestore(record)}
              >
                {t("shareAdmin.action.restore")}
              </Button>
              <Button
                size="small"
                danger
                onClick={() => handleHardDelete(record)}
              >
                {t("shareAdmin.action.hardDelete")}
              </Button>
            </span>
          ) : (
            <ShareResourceActions
              record={record}
              onChanged={refresh}
              compact
              enableHardDelete
              mode="dropdown"
            />
          )}
        </div>
      ),
    },
  ];
};
