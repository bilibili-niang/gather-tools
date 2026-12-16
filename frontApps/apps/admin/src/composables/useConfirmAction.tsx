/**
 * useConfirmAction — 危险操作确认弹窗统一收敛
 *
 * 收敛 share/list 页 6 处逐字重复的「let modal + useModal 确认弹窗」样板：
 * 结构统一为「content 内容区 + danger(可选) 主确认按钮 + 取消按钮」，
 * onConfirm 的失败提示统一交给 reqToast（此处只吞错不打扰）。
 *
 * assertBatchLimit — 批量操作条数上限守卫（原 7 处 message.warning 同构收敛）
 */
import type { VNodeChild } from "vue";
import { Button, message } from "@pkg/ui";
import { useModal } from "@pkg/core";
import { bridgeT } from "@pkg/utils";

export interface ConfirmActionOptions {
  title: string;
  /** 内容区渲染函数（惰性求值）；外层由 contentClassName 决定样式钩子 */
  content: () => VNodeChild;
  /** 内容区样式类（如 admin-share-enrich-confirm），样式写在宿主页面 scss */
  contentClassName?: string;
  width?: number;
  rootClassName?: string;
  confirmText: string;
  danger?: boolean;
  /** 确认回调；失败提示由 reqToast 统一处理 */
  onConfirm: () => void | Promise<void>;
}

export const useConfirmAction = (options: ConfirmActionOptions) => {
  // 点击时调用（无组件实例），用 utils 翻译桥而非 useI18n（vue-i18n 非 setup 调用即 throw）
  let modal: { close?: () => void } | null = null;
  modal = useModal({
    title: options.title,
    ...(options.width !== undefined ? { width: options.width } : {}),
    rootClassName: options.rootClassName,
    content: () => (
      <div class={options.contentClassName}>{options.content()}</div>
    ),
    actions: () => (
      <>
        <Button
          danger={options.danger}
          type="primary"
          onClick={async () => {
            modal?.close?.();
            try {
              await options.onConfirm();
            } catch {
              // 失败提示由 reqToast 统一处理
            }
          }}
        >
          {options.confirmText}
        </Button>
        <Button onClick={() => modal?.close?.()}>{bridgeT('core.confirm.cancel', '取消')}</Button>
      </>
    ),
  });
};

/** 批量上限守卫：超限 warning 并返回 false 中断，未超限返回 true 放行 */
export const assertBatchLimit = (
  ids: unknown[],
  max: number,
  verb: string,
): boolean => {
  if (ids.length <= max) return true;
  message.warning(
    bridgeT('core.confirm.batchLimit', `单次最多${verb} ${max} 条，当前已选 ${ids.length} 条，请减少选中数量`, { verb, max, count: ids.length }),
  );
  return false;
};
