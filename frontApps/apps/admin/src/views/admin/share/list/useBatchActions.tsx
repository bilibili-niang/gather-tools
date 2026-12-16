/**
 * Admin Share List - 多选批量操作组合函数
 *
 * 自 index.tsx 拆出（纯移动）：批量软删 / 硬删 / 恢复 / 上下架四个同构 handler
 * （assertBatchLimit → useConfirmAction → API → message → refresh + clearSelection）。
 */
import type { Ref } from "vue";
import { useI18n } from "vue-i18n";
import { message } from "@pkg/ui";
import {
  useConfirmAction,
  assertBatchLimit,
} from "@/composables/useConfirmAction";
import {
  adminBatchShareStatus,
  adminBatchDeleteShare,
  adminBatchHardDeleteShare,
  adminBatchRestoreShare,
} from "@/api/share";
import { SHARE_STATUS } from "@/constants/share";

interface BatchActionsDeps {
  /** 列表刷新（useSearchTable 产出；本组合函数装配先于其声明，调用方透传晚绑定包装） */
  refresh: () => void;
  /** 清空多选（useRowSelection 产出，引用透传） */
  clearSelection: () => void;
  /** 多选主键 ref（useRowSelection 产出，引用透传不克隆；四个 handler 以 ids 入参消费，工具条按钮直接读 .value） */
  selectedRowKeys: Ref<string[]>;
}

export const useBatchActions = (deps: BatchActionsDeps) => {
  // setup 时捕获（本函数由页面 setup 调用）；handler 点击时经闭包求值
  const { t } = useI18n();
  const { refresh, clearSelection } = deps;

  // ========== 批量软删（0925 P1-4：批量清理空壳/引流资源；软删可恢复） ==========
  const handleBatchDelete = (ids: string[]) => {
    if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.action"))) return;
    useConfirmAction({
      title: t("shareAdmin.confirm.batchDeleteTitle"),
      contentClassName: "admin-share-enrich-confirm",
      confirmText: t("shareAdmin.confirm.batchDeleteOk"),
      danger: true,
      content: () => (
        <>
          {t("shareAdmin.confirm.batchDeleteContent", { n: ids.length })}
          <br />
          <span class="admin-share-enrich-confirm__warn">
            {t("shareAdmin.confirm.batchDeleteWarn")}
          </span>
        </>
      ),
      onConfirm: async () => {
        const res = await adminBatchDeleteShare(ids);
        if (res?.isSuccess()) {
          message.success(
            t("shareAdmin.confirm.batchDeleteDone", {
              deleted: res.getData()?.deleted ?? 0,
              skipped: res.getData()?.skipped ?? 0,
            }),
          );
        }
        refresh();
        clearSelection();
      },
    });
  };

  // ========== 批量硬删除（2026-09-30：回收站彻底清除，物理删除不可恢复） ==========
  // 仅已软删行生效（后端同口径兜底跳过活行）；与批量软删分开两个按钮，避免误触不可逆操作
  const handleBatchHardDelete = (ids: string[]) => {
    if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.action"))) return;
    useConfirmAction({
      title: t("shareAdmin.confirm.batchHardTitle"),
      contentClassName: "admin-share-enrich-confirm",
      confirmText: t("shareAdmin.confirm.batchHardOk"),
      danger: true,
      content: () => (
        <>
          {t("shareAdmin.confirm.batchHardContent", { n: ids.length })}
          <br />
          <span class="admin-share-enrich-confirm__warn">
            {t("shareAdmin.confirm.batchHardWarn")}
          </span>
        </>
      ),
      onConfirm: async () => {
        const res = await adminBatchHardDeleteShare(ids);
        if (res?.isSuccess()) {
          message.success(
            t("shareAdmin.confirm.batchHardDone", {
              deleted: res.getData()?.deleted ?? 0,
              skipped: res.getData()?.skipped ?? 0,
            }),
          );
        }
        refresh();
        clearSelection();
      },
    });
  };

  // ========== 批量恢复软删行（回收站找回，与批量删除成对；此前只能逐条点「还原」） ==========
  // 仅已软删行生效（后端同口径跳过活行）；恢复后与单条还原同语义复位上架
  const handleBatchRestore = (ids: string[]) => {
    if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.action"))) return;
    useConfirmAction({
      title: t("shareAdmin.confirm.batchRestoreTitle"),
      contentClassName: "admin-share-enrich-confirm",
      confirmText: t("shareAdmin.confirm.batchRestoreOk"),
      content: () => (
        <>
          {t("shareAdmin.confirm.batchRestoreContent", { n: ids.length })}
          <br />
          <span class="admin-share-enrich-confirm__warn">
            {t("shareAdmin.confirm.batchRestoreWarn")}
          </span>
        </>
      ),
      onConfirm: async () => {
        const res = await adminBatchRestoreShare(ids);
        if (res?.isSuccess()) {
          message.success(
            t("shareAdmin.confirm.batchRestoreDone", {
              restored: res.getData()?.restored ?? 0,
              skipped: res.getData()?.skipped ?? 0,
            }),
          );
        }
        refresh();
        clearSelection();
      },
    });
  };

  // ========== 批量上架/下架（多选操作；删除不提供批量） ==========
  const handleBatchSetStatus = (ids: string[], status: number) => {
    if (!ids.length || !assertBatchLimit(ids, 500, t("shareAdmin.verb.action"))) return;
    const isOffline = status === SHARE_STATUS.OFFLINE;
    const actionLabel = isOffline ? t("shareAdmin.status.off") : t("shareAdmin.status.on");
    useConfirmAction({
      title: t("shareAdmin.confirm.batchStatusTitle", { action: actionLabel }),
      contentClassName: "admin-share-enrich-confirm",
      confirmText: t("shareAdmin.confirm.batchStatusOk", { action: actionLabel }),
      content: () => (
        <>
          {t("shareAdmin.confirm.batchStatusContent", { n: ids.length, action: actionLabel })}
          <br />
          <span class="admin-share-enrich-confirm__warn">
            {t("shareAdmin.confirm.batchStatusWarn")}
          </span>
        </>
      ),
      onConfirm: async () => {
        const res = await adminBatchShareStatus({ ids, status });
        if (res?.isSuccess()) {
          message.success(
            t("shareAdmin.confirm.batchStatusDone", {
              action: actionLabel,
              n: res.getData()?.affected ?? 0,
            }),
          );
        }
        refresh();
        clearSelection();
      },
    });
  };

  return {
    handleBatchDelete,
    handleBatchHardDelete,
    handleBatchRestore,
    handleBatchSetStatus,
  };
};
