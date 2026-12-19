/**
 * Admin Share List - 后台分享管理列表
 *
 * Story: 5.2-share-management-list（首次落地 useSearchTable）
 * 遵循 skill: use-search-table-modal/SKILL.md
 * 2026-10-27 拆分（纯移动）：常量/纯函数 → ./constants，异步任务 → ./useShareJobs，
 * 批量操作 → ./useBatchActions，表格列配置 → ./columns；本文件保留装配与工具条。
 */

import { defineComponent, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@pkg/ui";
import { useSearchTable } from "@pkg/core";
import {
  useConfirmAction,
  assertBatchLimit,
} from "@/composables/useConfirmAction";
import { useRowSelection } from "@/composables/useRowSelection";
import BatchSelection from "../components/BatchSelection";
import { useShareStore } from "@/store/share";
import {
  adminListSharePlatforms,
  adminRestoreShare,
  adminHardDeleteShare,
  getShareTagTypes,
  type ShareItem,
} from "@/api/share";
import type { RouteMeta } from "@/router/routeMeta";
import type { TableProps } from "@pkg/ui";
import {
  SHARE_STATUS,
  PLATFORM_TAG_LABEL,
  PLATFORM_TAG_OPTIONS,
  ORIGIN_COUNTRY_OPTIONS,
  translateOptions,
} from "@/constants/share";
import { useShareDetail } from "@/composables/useShareDetail";
import { useShareJobs } from "./useShareJobs";
import { useBatchActions } from "./useBatchActions";
import { useTableColumns } from "./columns";
import "./index.scss";

export const routeMeta: RouteMeta = {
  title: "分享管理",
  order: 10,
  requiresAuth: true,
  role: "admin",
  // 数据列表页锁高：补齐 st-* 稳定化链所依赖的 fillHeight 开关（见 index.scss）
  fillHeight: true,
};

export default defineComponent({
  name: "AdminShareList",
  setup() {
    // ---- 组合式 API / 资源标签选项（供表格列筛选下拉）----
    const { t } = useI18n();
    const store = useShareStore();

    // 「类型」= 标签管理"资源分类"类型下的标签（字典式，运营可维护）。
    // resourceTagOptions 用 reactive 数组传给 Select，异步拉取后 push 仍会触发下拉更新
    const resourceTagOptions = reactive<any[]>([]);
    const resourceTagIds = ref<Set<string>>(new Set());

    const loadResourceTags = async () => {
      const res = await getShareTagTypes();
      if (!res?.isSuccess()) return;
      const categoryType = (res.getData() ?? []).find(
        (ty) => ty.name === "资源分类",
      );
      if (!categoryType) return;
      resourceTagOptions.push(
        ...categoryType.tags.map((tag) => ({ value: tag.id, label: tag.name })),
      );
      resourceTagIds.value = new Set(categoryType.tags.map((tag) => tag.id));
    };
    onMounted(loadResourceTags);

    // ---- 行操作：恢复 / 彻底删除 ----
    const handleRestore = async (record: any) => {
      await adminRestoreShare(record.id);
      refresh();
    };

    // 硬删除（回收站彻底清除）：仅软删行展示入口；物理删除不可恢复，连带清掉作品/标签关联。
    // 后端同口径兜底：仅已软删行生效，活行 400 拒绝（防绕过前端误删）
    const handleHardDelete = (record: any) => {
      useConfirmAction({
        title: t("shareAdmin.confirm.hardTitle"),
        rootClassName: "admin-share-remove-confirm",
        contentClassName: "admin-share-enrich-confirm",
        confirmText: t("shareAdmin.confirm.hardOk"),
        danger: true,
        content: () => (
          <>
            {t("shareAdmin.confirm.hardContent", {
              name: record.title,
              platform: record.platform,
            })}
            <br />
            <span class="admin-share-enrich-confirm__warn">
              {t("shareAdmin.confirm.hardWarn")}
            </span>
          </>
        ),
        onConfirm: async () => {
          await adminHardDeleteShare(record.id);
          refresh();
        },
      });
    };

    // 资源详情弹窗（2026-11-24 抽 composables/useShareDetail，条目成员资源弹窗同源复用）；
    // 「检测此链接」仍走本页 useShareJobs 异步任务（WS 进度）；onLinkCheck 闭包引用
    // 后文声明的 jobs，与原 handleViewDetail 同模式（调用时才求值，晚绑定）
    // ---- 共享编排：详情弹窗 / 表格刷新 / 异步作业 / 批量操作 / 窄屏适配 ----
    const { openShareDetail } = useShareDetail({
      onLinkCheck: (shareId) => jobs.handleLinkCheck({ id: shareId }),
    });

    // ========== 异步任务（链接检测/文件树/TMDB/Excel，./useShareJobs） ==========
    // 原文件 job 的 onFinished 闭包对 refresh 的引用晚于 useSearchTable 声明（晚绑定）；
    // 拆分后 jobs/batchActions 装配先于 useSearchTable，经透传包装保持同等求值时序（不提前取值）
    let searchTableRefresh: (() => void) | null = null;
    const refreshTable = () => searchTableRefresh?.();
    const jobs = useShareJobs({ refresh: refreshTable });

    // ========== 多选批量操作 ==========
    // SearchTable 把 config.table 展开成 nativeProps 直传 AntTable；
    // table 配置须为函数式（useComputedValue 支持 () => T），每次渲染生成纯对象，
    // rowSelection.selectedRowKeys 读取 ref.value，选中态/工具条计数随之响应更新
    // 多选状态统一走 useRowSelection（与 items/report/review 同源）
    const { selectedRowKeys, makeRowSelection, clearSelection } =
      useRowSelection();
    // 移动端视口（标题列固定左侧 + 收窄用；matchMedia 监听横竖屏/拉窗切换）
    const mobileMq = window.matchMedia("(max-width: 768px)");
    const isMobileViewport = ref(mobileMq.matches);
    const handleMobileMqChange = (e: MediaQueryListEvent) => {
      isMobileViewport.value = e.matches;
    };
    mobileMq.addEventListener("change", handleMobileMqChange);
    onBeforeUnmount(() => {
      mobileMq.removeEventListener("change", handleMobileMqChange);
    });

    // 批量入口（工具条按钮；原内联于 setup，现消费 jobs 的 start 包装）
    // ---- 批量入口：树操作 / 查重 / 补全 / 重匹配（选中行驱动）----
    const handleTreeSelected = () => {
      const ids = selectedRowKeys.value;
      if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.refresh"))) return;
      jobs.startTreeRefresh(ids);
    };
    const handleCheckSelected = () => {
      const ids = selectedRowKeys.value;
      if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.check"))) return;
      jobs.startLinkCheck({ ids, limit: ids.length });
    };
    const handleEnrichSelected = () => {
      const ids = selectedRowKeys.value;
      if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.match"))) return;
      jobs.handleBatchTmdbEnrich(ids);
    };
    // P3 批量重匹配：逐条 LLM + TMDB，成本高于富化，上限 50
    const handleRematchSelected = () => {
      const ids = selectedRowKeys.value;
      if (!ids.length || !assertBatchLimit(ids, 50, t("shareAdmin.verb.match"))) return;
      jobs.handleBatchRematch(ids);
    };

    // 批量软删/硬删/恢复/上下架（./useBatchActions）
    const batchActions = useBatchActions({
      refresh: refreshTable,
      clearSelection,
      selectedRowKeys,
    });

    // 平台筛选动态化（0925 用户需求：平台列表从接口获取）——静态 PLATFORM_TAG_OPTIONS
    // 在平台枚举扩容后会漏新平台（天翼/移动/磁力曾漏）。管理端走全量口径接口，
    // 拉取失败回落静态常量（筛选兜底可用性优先）。选项供表头列筛选消费（不带数量后缀；
    // 2026-10-02 顶部筛选条与表头重复的维度已按「表头筛选优先」移除）
    // select 组件按 Array.isArray 消费 options（Ref 会被丢弃），沿用 resourceTagOptions
    // 的 reactive 数组 + push 先例：初始静态兜底，拉取成功后 push 动态选项
    const platformColumnFilterOptions = reactive<any[]>([
      ...PLATFORM_TAG_OPTIONS,
    ]);
    onMounted(async () => {
      // 失败已由 api 层 reqToast 提示并 resolve null（不 reject）：跳过赋值即保持回落静态选项
      const res = await adminListSharePlatforms();
      if (res?.isSuccess()) {
        const list = res.getData() ?? [];
        if (list.length) {
          platformColumnFilterOptions.length = 0;
          for (const p of list) {
            platformColumnFilterOptions.push({
              value: p.platform,
              label: PLATFORM_TAG_LABEL[p.platform]?.label ?? p.platform,
              labelKey: "dict.platform." + p.platform,
            });
          }
        }
      }
    });

    // toolbar 用函数式插槽（渲染时才求值，选中计数随 ref 响应更新）；
    // rowSelection 传普通对象，selectedRowKeys 引用外部 ref（antd-vue 内部兼容 Ref 读取）
    // ---- 工具栏渲染 / 表格装配（列筛选选项 + useSearchTable）----
    const renderToolbar = () => (
      <div class="admin-share-batch-bar">
        <Button onClick={jobs.handleExcelImport}>{t('shareAdmin.toolbar.excelImport')}</Button>
        <Button onClick={jobs.handleBatchLinkCheck}>{t('shareAdmin.toolbar.batchCheck')}</Button>
        {selectedRowKeys.value.length > 0 && (
          <BatchSelection count={selectedRowKeys.value.length} onClear={clearSelection}>
            <Button
              type="primary"
              disabled={jobs.linkCheckJob.active.value}
              onClick={handleCheckSelected}
            >
              {t('shareAdmin.toolbar.checkLinks')}
            </Button>
            <Button
              disabled={jobs.tmdbEnrichJob.active.value}
              onClick={() =>
                batchActions.handleBatchSetStatus(
                  selectedRowKeys.value,
                  SHARE_STATUS.OFFLINE,
                )
              }
            >
              {t('shareAdmin.status.off')}
            </Button>
            <Button
              type="primary"
              ghost
              onClick={() =>
                batchActions.handleBatchSetStatus(selectedRowKeys.value, SHARE_STATUS.ONLINE)
              }
            >
              {t('shareAdmin.status.on')}
            </Button>
            <Button
              type="primary"
              ghost
              disabled={jobs.tmdbEnrichJob.active.value}
              onClick={handleEnrichSelected}
            >
              {t('shareAdmin.toolbar.enrichTmdb')}
            </Button>
            <Button
              ghost
              disabled={jobs.rematchJob.active.value}
              onClick={handleRematchSelected}
            >
              {t('shareAdmin.toolbar.rematchTmdb')}
            </Button>
            <Button
              disabled={jobs.fileTreeJob.active.value}
              onClick={handleTreeSelected}
            >
              {t('shareAdmin.toolbar.refreshTree')}
            </Button>
            <Button onClick={() => batchActions.handleBatchRestore(selectedRowKeys.value)}>
              {t('shareAdmin.action.restore')}
            </Button>
            <Button
              danger
              onClick={() => batchActions.handleBatchDelete(selectedRowKeys.value)}
            >
              {t('shareAdmin.confirm.batchDeleteTitle')}
            </Button>
            <Button
              danger
              type="primary"
              onClick={() => batchActions.handleBatchHardDelete(selectedRowKeys.value)}
            >
              {t('shareAdmin.action.hardDelete')}
            </Button>
          </BatchSelection>
        )}
      </div>
    );

    // toolbar 用渲染函数插槽（每次渲染求值 → 选中计数/按钮禁用态随 ref 响应更新）；
    // useSearchTable 只把第二参 slots 透传给 SearchTable，_Table 函数组件不吃 v-slots
    const { Table, refresh } = useSearchTable(
      {
        key: "admin-share-list",
        // 动态展示列：表头「共 N 条」前出「展示列」下拉，勾选持久化 localStorage（键取 config.key）
        columnSettings: true,
        className: "admin-share-list",
        requestURL: "/api/admin/share/list",
        // 默认按发布时间降序（与后端默认排序一致，同时点亮发布时间列表头排序箭头）
        defaultDescs: "createdAt",
        // 分页回归常规档位（2026-10-13 性能优化：1000/页渲染上万 DOM 卡顿，管理端查全量数据改用导出/筛选）
        pageSizeOptions: [20, 50, 100],
        // 函数式配置（useComputedValue）：label/占位随语言切换重算
        filter: () => ({
          list: [
            // 仅保留标题输入：平台/类型/状态/链接状态/来源类型/AI 识别与表头列筛选重复，
            // 2026-10-02 用户拍板「表头筛选优先」，这些维度统一走表头漏斗（列头筛选写透
            // filter state 单一数据源，重置/图标受控投影不受筛选条配置影响）
            {
              key: "keyword",
              label: t("shareAdmin.filter.keyword"),
              type: "input",
              fixed: true,
              flex: 4,
              minWidth: 220,
            },
            {
              key: "country",
              label: t("shareAdmin.filter.country"),
              type: "select",
              autoSearchOnChange: true,
              fixed: true,
              // 占位「全部国家/地区」较长：150px 扣掉 label 后选区仅 ~74px 放不下（2026-11-24）
              // flex 遵循 use-search-table-modal 规则：最小 4（2026-11-26 技能收口）
              flex: 4,
              minWidth: 200,
              config: { options: translateOptions([...ORIGIN_COUNTRY_OPTIONS], t), placeholder: t("shareAdmin.filter.countryAll") },
            },
          ],
        }),
        onInterceptRequest: (params) => ({
          current: params.current,
          size: params.size,
          // 表头排序（SearchTable sorterRef 产出，snake_case 由后端白名单归一）
          ascs: params.ascs,
          descs: params.descs,
          keyword: params.keyword,
          platform: params.platform || undefined,
          // 字符串直传（axios 默认把数组序列化成 tagIds[]=x，后端 q.tagIds 取不到）
          tagIds: params.tagIds
            ? Array.isArray(params.tagIds)
              ? params.tagIds.join(",")
              : String(params.tagIds)
            : undefined,
          // 0929：「已删除」哨兵值 2 不透传给 status（库里恒无 status=2 行），由下方翻译成 deleted='true'（deletedAt 维度）
          status:
            params.status !== undefined &&
            params.status !== null &&
            params.status !== "" &&
            Number(params.status) !== SHARE_STATUS.DELETED
              ? Number(params.status)
              : undefined,
          deleted:
            Number(params.status) === SHARE_STATUS.DELETED ? "true" : undefined,
          linkStatus:
            params.linkStatus !== undefined &&
            params.linkStatus !== null &&
            params.linkStatus !== ""
              ? Number(params.linkStatus)
              : undefined,
          sourceType: params.sourceType || undefined,
          // 0922 T6.3：AI 识别状态（'' 表示不限；'__none__' 由后端译为 NULL）
          aiReviewStatus: params.aiReviewStatus || undefined,
          // 2026-10-10：刮削匹配状态（'' 表示不限）
          metaMatchStatus: params.metaMatchStatus || undefined,
          // 2026-10-15：出品国家/地区筛选（ISO 码，后端正则白名单）
          country: params.country || undefined,
          // 列头「提取码」派生态过滤（列头筛选写透进筛选条 state，经此处映射）
          codeStatus: params.codeStatus || undefined,
          // 列头「文件树」筛选（'true'/'false' 字符串直传，后端翻 boolean 走生成列 where）
          hasTree: params.hasTree || undefined,
        }),
        table: () => ({
          // fixed 布局：列严格按 width 渲染，长标题 ellipsis 截断——tableLayout auto 下
          // 浏览器按内容重排，切换筛选后最长标题会把标题列撑到半屏宽
          tableLayout: "fixed" as const,
          rowSelection: makeRowSelection(),
          // 工厂返回的列对象无显式标注（fixed 三元宽化为 string），按 antd 列类型收窄；
          // 列定义真源在 ./columns.tsx（本批次清单外），宽化治理随该文件另批处理
          columns: useTableColumns({
            t,
            isMobileViewport,
            resourceTagOptions,
            resourceTagIds,
            platformColumnFilterOptions,
            refresh,
            handleViewDetail: (record: ShareItem) => openShareDetail(record.id),
            handleRestore,
            handleHardDelete,
          }) as TableProps<any>["columns"],
        }),
      },
      { toolbar: renderToolbar },
    );
    // 回填晚绑定透传（jobs/batchActions 的 refresh 均经 refreshTable 求值，此处不提前）
    searchTableRefresh = refresh;

    return () => <Table />;
  },
});
