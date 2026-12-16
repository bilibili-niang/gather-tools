/**
 * Share Work 页面私有纯函数（拆分自 index.tsx，纯移动不改逻辑）：
 * 文件数现算 / 明细卡链接状态文案 / 无树原因标注。依赖常量 LINK_STATUS 一并随迁，
 * 状态编排（懒加载缓存/竞态序号/播放链路/刷新语义）仍归 index.tsx。
 */
import { LINK_STATUS } from "@/constants/share";
import type { ShareItem } from "@/api/share";

/** 文件数：存储值 fileCount 不可信（历史坑），有树时递归现算，无树回退存储值
 *  根节点本身是文件（2026-10-09 单文件分享不包合成目录壳）时直接计 1 */
export const realFileCount = (node: any): number => {
  if (node?.type === "file") return 1;
  let n = 0;
  for (const child of node?.children ?? []) {
    n += child.type === "dir" ? realFileCount(child) : 1;
  }
  return n;
};

/** 明细卡「链接状态」文案（原渲染区行内三元随迁）：
 *  注意 ERROR 文案是「检测异常」，与 constants/share 的 LINK_STATUS_LABEL「异常」不同，勿合并 */
export const linkStatusLabel = (
  linkStatus: number | null | undefined,
): string =>
  linkStatus === LINK_STATUS.VALID
    ? "有效"
    : linkStatus === LINK_STATUS.INVALID
      ? "已失效"
      : linkStatus === LINK_STATUS.ERROR
        ? "检测异常"
        : "待检测";

/** 无树原因标注（2026-10-04）：磁力天然无树 / 失效链取不到 / 缺码锁树 / 未探测可补——
 *  替代干巴巴的「暂未获取到目录结构」，管理员一眼知道该不该补 */
export const getTreeEmptyReason = (rec: ShareItem | null): string => {
  if (!rec) return "暂未获取到该资源的目录结构。";
  if (rec.platform === "MAGNET") return "磁力/电驴资源：链接有效但无网盘目录结构（DHT 元数据不可得）。";
  if (Number(rec.linkStatus) === LINK_STATUS.INVALID) return "链接已失效，无法获取目录结构。";
  if (Number(rec.linkStatus) === LINK_STATUS.VALID)
    return "链接有效但目录不可访问（缺提取码或分享受限），未能获取目录结构。";
  if (Number(rec.linkStatus) === LINK_STATUS.UNCHECKED || Number(rec.linkStatus) === LINK_STATUS.ERROR)
    return "链接尚未探测成功，可执行「检测链接」「更新文件树」补齐。";
  return "暂未获取到该资源的目录结构。";
};
