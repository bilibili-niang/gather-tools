/**
 * Share API 客户端（域拆分入口）
 *
 * 2026-10-22 由单文件 1255 行拆分为域文件；本文件仅 re-export，
 * 调用方 import 路径（@/api/share）零改动。
 */

export * from "./types";
export * from "./public";
export * from "./admin";
export * from "./jobs";
export * from "./report";
export * from "./itemManage";
export * from "./workManage";
