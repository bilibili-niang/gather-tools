/**
 * Admin Share List - 异步任务组合函数
 *
 * 自 index.tsx 拆出（纯移动）：链接检测 / 文件树刷新 / TMDB 匹配 / Excel 导入
 * 四个 useShareAsyncJob 实例与 start 包装；tmdb/excel 的入口 handler 因直写
 * job 内部 ids/file 闭包变量，一并随迁。
 */
import { Button } from "@pkg/ui";
import { useModal } from "@pkg/core";
import { useI18n } from "vue-i18n";
import { useShareAsyncJob } from "@/composables/useShareAsyncJob";
import { useConfirmAction } from "@/composables/useConfirmAction";
import BatchRematchReviewModal from "@/components/BatchRematchReviewModal";
import ExcelImportModal from "./components/ExcelImportModal";
import {
  adminRefreshFileTree,
  adminTmdbEnrichByIds,
  adminTmdbRematchBatch,
  adminImportExcel,
  type TmdbEnrichProgress,
  type TmdbEnrichSummary,
  type TmdbRematchProgress,
  type TmdbRematchSummary,
  type ExcelImportProgress,
  type ExcelImportFinished,
} from "@/api/share";
import { SHARE_MODAL_WIDTH, WS_TOPIC_PREFIX } from "@/constants/share";
import { useShareLinkCheck } from "@/composables/useShareLinkCheck";

interface ShareJobsDeps {
  /** 列表刷新（useSearchTable 产出；本组合函数装配先于其声明，调用方透传晚绑定包装） */
  refresh: () => void;
}

export const useShareJobs = (deps: ShareJobsDeps) => {
  // setup 时捕获（本函数由页面 setup 调用）；闭包 t 在 WS 事件/点击时求值
  const { t } = useI18n();
  const { refresh } = deps;

  // ========== 链接检测（单条/批量共用）：配置抽 composables/useShareLinkCheck
  // （2026-11-24 条目成员资源弹窗「检测此链接」同源复用，避免两页各配一份 useShareAsyncJob）
  const linkCheck = useShareLinkCheck({ onFinished: refresh });

  const handleLinkCheck = (record: any) => linkCheck.handleLinkCheck(record.id);

  const handleBatchLinkCheck = () =>
    linkCheck.startLinkCheck({ scope: "pending", limit: 20 });

  // ========== 批量更新文件树（2026-10-10：选中资源立即建树，不等后台队列；
  // 复用 /share/file-tree/refresh 的 ids 入口，单条「更新文件树」同源） ==========
  let treeRefreshIds: string[] = [];
  const fileTreeJob = useShareAsyncJob<
    { updated: number; unchanged: number; failed: number },
    { total: number; updated: number; unchanged: number; failed: number }
  >({
    msgKey: "admin-share-file-tree-refresh",
    emptyMessage: t("shareAdmin.jobs.treeEmpty"),
    runningLabel: t("shareAdmin.jobs.treeRunning"),
    topicPrefix: WS_TOPIC_PREFIX.fileTreeRefresh,
    // 单条探测走网盘 API（风控限速 800ms+），估 20s/条 + 60s 缓冲（与单条动作同参）
    estimateMsPerItem: 20_000,
    bufferMs: 60_000,
    start: () => adminRefreshFileTree(treeRefreshIds),
    formatProgress: (s, c, total) =>
      t("shareAdmin.jobs.treeProgress", { current: c, total, updated: s.updated, unchanged: s.unchanged, failed: s.failed }),
    formatDone: (s, total) =>
      t("shareAdmin.jobs.treeDone", { total, updated: s.updated, unchanged: s.unchanged, failed: s.failed }),
    onFinished: () => refresh(),
  });

  // start 包装：写入本次 ids 后立即执行（原 handleTreeSelected 内联赋值同语义）
  const startTreeRefresh = (ids: string[]) => {
    treeRefreshIds = ids;
    return fileTreeJob.run();
  };

  // ========== TMDB 批量匹配（异步任务 + WS 进度；确认后执行会覆盖现有元数据） ==========
  let tmdbEnrichIds: string[] = [];
  const tmdbEnrichJob = useShareAsyncJob<
    TmdbEnrichProgress["summary"],
    Omit<TmdbEnrichSummary, "total">
  >({
    msgKey: "admin-share-tmdb-enrich",
    emptyMessage: t("shareAdmin.jobs.tmdbEmpty"),
    runningLabel: t("shareAdmin.jobs.tmdbRunning"),
    topicPrefix: WS_TOPIC_PREFIX.tmdbEnrich,
    estimateMsPerItem: 20_000,
    bufferMs: 60_000,
    start: () => adminTmdbEnrichByIds(tmdbEnrichIds),
    formatProgress: (summary, current, total, step) =>
      t("shareAdmin.jobs.tmdbProgress", {
        current,
        total,
        step: step?.stepLabel ? t("shareAdmin.jobs.tmdbStep", { label: step.stepLabel }) : "",
        enriched: summary.enriched,
        notFound: summary.notFound,
        failed: summary.failed,
      }),
    formatDone: (summary, total) =>
      t("shareAdmin.jobs.tmdbDone", {
        total,
        enriched: summary.enriched,
        notFound: summary.notFound,
        failed: summary.failed,
      }),
    onFinished: () => refresh(),
  });

  const handleBatchTmdbEnrich = (ids: string[]) => {
    useConfirmAction({
      title: t("shareAdmin.confirm.tmdbTitle"),
      contentClassName: "admin-share-enrich-confirm",
      confirmText: t("shareAdmin.confirm.tmdbOk"),
      content: () => (
        <>
          {t("shareAdmin.confirm.tmdbContent", { n: ids.length })}
          <br />
          {t("shareAdmin.confirm.tmdbStep1")}
          <br />
          {t("shareAdmin.confirm.tmdbStep2")}
          <br />
          <span class="admin-share-enrich-confirm__warn">
            {t("shareAdmin.confirm.tmdbWarn")}
          </span>
        </>
      ),
      onConfirm: () => {
        tmdbEnrichIds = ids;
        tmdbEnrichJob.run();
      },
    });
  };

  // ========== TMDB 批量重匹配（P3，2026-12-05）：逐条 LLM 识别 + 重绑，force 可解锁手动绑定 ==========
  // WS 复用 enrich topic（事件按 jobId 隔离），summary 形状独立（matched/skipped/notFound/failed）
  const rematchIds: string[] = [];
  const rematchForce = false;
  const rematchJob = useShareAsyncJob<
    TmdbRematchProgress["summary"],
    Omit<TmdbRematchSummary, "total">
  >({
    msgKey: "admin-share-tmdb-rematch",
    emptyMessage: t("shareAdmin.jobs.rematchEmpty"),
    runningLabel: t("shareAdmin.jobs.rematchRunning"),
    topicPrefix: WS_TOPIC_PREFIX.tmdbEnrich,
    // 逐条 LLM + 两次 TMDB 请求，30s/条 + 60s 缓冲
    estimateMsPerItem: 30_000,
    bufferMs: 60_000,
    start: () => adminTmdbRematchBatch(rematchIds, rematchForce),
    formatProgress: (summary, current, total) =>
      t("shareAdmin.jobs.rematchProgress", {
        current,
        total,
        matched: summary.matched,
        skipped: summary.skipped,
        notFound: summary.notFound,
        failed: summary.failed,
      }),
    formatDone: (summary, total) =>
      t("shareAdmin.jobs.rematchDone", {
        total,
        matched: summary.matched,
        skipped: summary.skipped,
        notFound: summary.notFound,
        failed: summary.failed,
      }),
    onFinished: () => refresh(),
  });

  // 批量重匹配（2026-12-12 重做）：从「一键跑批进度条」改为「逐条翻页确认」弹窗，
  // 每条人工核对候选结果后再应用，规避批量覆盖错配（12-11 短剧合集错绑同类风险）。
  // 原异步跑批 rematchJob / adminTmdbRematchBatch 保留不删，便于回滚；WS 进度沿用 enrich topic。
  const handleBatchRematch = (ids: string[]) => {
    let modal: { close?: () => void } | null = null;
    modal = useModal({
      title: t("shareAdmin.confirm.rematchTitle"),
      width: SHARE_MODAL_WIDTH.BATCH_REVIEW,
      centered: true,
      rootClassName: "batch-rematch-review-wrapper",
      content: () => (
        <BatchRematchReviewModal
          shareIds={ids}
          onFinished={() => refresh()}
          onClose={() => modal?.close?.()}
        />
      ),
    });
  };

  // Excel 资源清单导入（.docs/09-28/Excel导入资源功能需求.md）：
  // 弹窗只做文件选择+预览，确认后由本页持有的 job 执行（弹窗卸载不影响 WS 进度）
  let excelImportFile: File | null = null;
  const excelImportJob = useShareAsyncJob<
    ExcelImportProgress,
    ExcelImportFinished
  >({
    msgKey: "admin-share-excel-import",
    emptyMessage: t("shareAdmin.jobs.excelEmpty"),
    runningLabel: t("shareAdmin.jobs.excelRunning"),
    topicPrefix: "share:excel-import",
    // 远程库 bulkCreate 每 200 条约 1s，单条 50ms 已留足余量
    estimateMsPerItem: 50,
    bufferMs: 30_000,
    start: () => adminImportExcel(excelImportFile as File),
    formatProgress: (summary, current, total) =>
      t("shareAdmin.jobs.excelProgress", {
        current,
        total,
        inserted: summary.inserted,
        duplicated: summary.duplicated,
        errors: summary.errors,
      }),
    formatDone: (summary, total) =>
      t("shareAdmin.jobs.excelDone", {
        total,
        inserted: summary.inserted,
        duplicated: summary.duplicated,
        errors: summary.errors,
      }),
    onFinished: () => refresh(),
  });

  const handleExcelImport = () => {
    let modal: { close?: () => void } | null = null;
    modal = useModal({
      title: t("shareAdmin.excel.title"),
      width: 560,
      rootClassName: "admin-share-excel-import-modal",
      content: () => (
        <ExcelImportModal
          onConfirm={(file: File) => {
            modal?.close?.();
            excelImportFile = file;
            excelImportJob.run();
          }}
        />
      ),
      actions: () => (
        <>
          <Button onClick={() => modal?.close?.()}>{t("common.close")}</Button>
        </>
      ),
    });
  };

  return {
    // 对外保留 linkCheckJob 命名（index.tsx 工具条读 .active）与 startLinkCheck 形状，调用方零改动
    linkCheckJob: linkCheck,
    fileTreeJob,
    tmdbEnrichJob,
    rematchJob,
    excelImportJob,
    startLinkCheck: linkCheck.startLinkCheck,
    handleLinkCheck,
    handleBatchLinkCheck,
    startTreeRefresh,
    handleBatchTmdbEnrich,
    handleBatchRematch,
    handleExcelImport,
  };
};
