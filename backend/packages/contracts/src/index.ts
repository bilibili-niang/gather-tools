/**
 * @zandian/contracts — 前后端共享契约单一真源
 *
 * 按域分文件；只放纯数据（as const 字面值 + typeof 派生类型 + 纯函数助手），
 * 禁止引入任何运行时依赖（backend 与 frontApps 是隔离 workspace，靠 link: 跨 workspace 引用，
 * 见 .docs/11-04/前后端契约治理与薄弱点修复方案.md §2.2 方案 B）。
 */
export * from './share.js'
export * from './blog.js'
export * from './workflow.js'
export * from './realtime.js'
export * from './response.js'
export * from './market.js'
export * from './auth.js'
export * from './permission.js'
export * from './message.js'
export * from './resume.js'
