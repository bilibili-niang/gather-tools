/**
 * Share API 类型桶出口（2026-10-27 自单文件 types.ts 按域拆分）
 *
 * 全量 export * 转发，@/api/share 的 export * from "./types" 解析到本文件，
 * 导出名与拆分前一致（消费方零改动）。域划分：
 * core（文件树/TMDB 元数据/ShareItem/列表参数）· public（C 端公共）·
 * jobs（批量任务）· meta（多源刮削与手动绑定）· misc（播放/举报）·
 * items（条目管理；含 ItemManageShareEdge——原第二处同名异形 ShareItemEdge 更名）
 */

export * from "./core";
export * from "./public";
export * from "./jobs";
export * from "./meta";
export * from "./misc";
export * from "./items";
export * from "./works";
