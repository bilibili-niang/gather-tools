/**
 * 消息盒子契约（前后端单一真源）
 *
 * 迁移自：frontApps/apps/admin/src/api/message/index.ts 的 UserMessageItem（前端逐字段镜像
 * 后端 userMessage 表行结构）+ MESSAGE_TYPE_LABELS（key 集与后端 MessageService.JOB_TYPE_LOG_TAG
 * 既往双写漂移：前端漏 excel-import/ai-review，新代码若按前端 key 集写 switch 会漏分支）。
 *
 * UserMessage 行结构权威版见 backend/apps/crossPlatformBackend/src/schema/user/UserMessage.ts；
 * MESSAGE_TYPE_KEYS 为消息 type 字段取值全集（任务回执写入方=MessageService.notifyTaskEvent，
 * 消费方=前端 MessageBell MESSAGE_TYPE_LABELS）。
 */

/** 消息任务类型 key 全集（含历史已下线 key：passcode-recovery 保留供历史回执展示） */
export const MESSAGE_TYPE_KEYS = [
  'link-check',
  'tmdb-enrich',
  'file-tree-refresh',
  'excel-import',
  'ai-review',
  // 2026-12-10 条目页「LLM 识别并匹配」（ItemLlmMatchJob，条目维度，区别于 ai-review 的审查引擎）
  'item-llm-match',
  'workflow',
  'passcode-recovery'
] as const

export type MessageTaskType = (typeof MESSAGE_TYPE_KEYS)[number]

/** 消息任务类型 → 中文展示名（后端 SequentialItemJob 各子任务 label 同源） */
export const MESSAGE_TYPE_LABELS = {
  'link-check': '链接检测',
  'tmdb-enrich': 'TMDB 匹配',
  'file-tree-refresh': '文件树刷新',
  'excel-import': 'Excel 导入',
  'ai-review': 'AI 识别',
  'item-llm-match': 'LLM 识别匹配',
  workflow: '工作流',
  // passcode-recovery（提取码找回）已下线，标签保留供历史回执展示
  'passcode-recovery': '提取码找回'
} satisfies Record<MessageTaskType, string>

/** 消息级别（userMessage.level 字段取值） */
export const MESSAGE_LEVELS = ['info', 'success', 'warning', 'error'] as const

export type MessageLevel = (typeof MESSAGE_LEVELS)[number]

/** 消息行结构（userMessage 表行，与后端 MessageService.UserMessagePlain 对齐） */
export interface UserMessageItem {
  id: string
  userId: string
  /** 任务类型，取值见 MESSAGE_TYPE_KEYS */
  type: string
  /** info / success / warning / error */
  level: string
  title: string
  content: string | null
  jobId: string | null
  /** 0=未读 1=已读 */
  status: number
  readAt: string | null
  createdAt: string
}
