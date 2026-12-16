/**
 * 网盘平台 → 彩色 icon 资产映射（C 端统一）。
 *
 * 2026-12-07 从 WorkCardItem 私有目录提升为公共常量：
 * 首页 hover 平台组、作品详情页版本卡、搜索/相关/热门资源卡共用同一份资产，
 * 避免「列表是图标、详情页是文字」的视觉割裂。
 *
 * icon 来源：各网盘官网 favicon（ALIYUN/QUARK/BAIDU/PAN_115/PAN_123/TIANYI/LANZOU）；
 * MAGNET/OTHER 与未收录平台回退通用云朵线性图标（cloud-other.svg，白色描边适配深色海报遮罩）。
 * 移动云盘(CMCC)/OneDrive/Google 官网资产抓取失败且库内暂无量，暂走通用回退。
 */
import aliyunIcon from "@/assets/platforms/aliyun.ico";
import baiduIcon from "@/assets/platforms/baidu.ico";
import cloudOtherIcon from "@/assets/platforms/cloud-other.svg";
import lanzouIcon from "@/assets/platforms/lanzou.ico";
import magnetIcon from "@/assets/platforms/magnet.svg";
import pan115Icon from "@/assets/platforms/pan115.ico";
import pan123Icon from "@/assets/platforms/pan123.ico";
import quarkIcon from "@/assets/platforms/quark.ico";
import tianyiIcon from "@/assets/platforms/tianyi.png";

export const PLATFORM_ICONS: Record<string, string> = {
  ALIYUN: aliyunIcon,
  QUARK: quarkIcon,
  BAIDU: baiduIcon,
  PAN_115: pan115Icon,
  PAN_123: pan123Icon,
  TIANYI: tianyiIcon,
  LANZOU: lanzouIcon,
  MAGNET: magnetIcon,
};

export const FALLBACK_PLATFORM_ICON = cloudOtherIcon;

/** 平台 → icon URL：空平台返回 undefined（UI 层回退文字 tag），未知平台走通用云朵 */
export const platformIconFor = (platform?: string | null): string | undefined => {
  if (!platform) return undefined;
  return PLATFORM_ICONS[platform] ?? FALLBACK_PLATFORM_ICON;
};
