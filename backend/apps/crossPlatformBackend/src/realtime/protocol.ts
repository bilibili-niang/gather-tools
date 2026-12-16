/**
 * WS 协议类型入口（兼容层）
 *
 * 2026-11-18 消息结构真源迁入 @zandian/contracts（前后端单一真源，C02 延续）。
 * 本文件保留原 import 路径，改为 re-export，避免改动 eventBus / wsGateway 等下游。
 * 契约定义见 backend/packages/contracts/src/realtime.ts。
 */
export type {
  RealtimeClientMessage,
  RealtimeEvent,
  RealtimeAck,
  RealtimeError,
  RealtimeServerMessage,
  RealtimePublishEvent
} from '@zandian/contracts'
