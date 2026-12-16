/**
 * API 聚合出口（§17.12：api/<模块>/index.ts 一个模块一个目录，本入口聚合导出）。
 * request.ts 为基础层实例，不在此聚合（各模块自行 import）。
 * 现有消费方从 '@/api/<模块>' 显式导入的写法不受影响。
 */
export * from './user'
export * from './blog'
export * from './cron'
export * from './message'
export * from './pan-crawl'
export * from './pan-crawl/search-provider'
export * from './share'
export * from './shareHealth'
export * from './workflow'
export * from './aiQuiz'
export * from './playHistory'

// cron 与 workflow 均导出同名 ConfigField，export * 并存会产生歧义（TS2308），
// 显式 re-export 消歧（优先级高于 star 导出，此处取 cron 定时任务表单字段定义）
export type { ConfigField } from './cron'
