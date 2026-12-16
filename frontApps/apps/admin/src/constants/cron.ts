import type { StatusTagConfig } from './types'

/** 定时任务状态标签（带颜色） */
export const CRON_STATUS_TAG_LABEL: StatusTagConfig = {
  idle: { label: '空闲', labelKey: 'common.cronStatus.idle', color: 'green' },
  running: { label: '运行中', labelKey: 'common.cronStatus.running', color: 'blue' },
  paused: { label: '已暂停', labelKey: 'common.cronStatus.paused', color: 'orange' },
  error: { label: '异常', labelKey: 'common.cronStatus.error', color: 'red' }
}

/** 定时任务日志状态标签（带颜色） */
export const CRON_LOG_STATUS_TAG_LABEL: StatusTagConfig = {
  running: { label: '执行中', labelKey: 'common.cronLogStatus.running', color: 'blue' },
  success: { label: '成功', labelKey: 'common.cronLogStatus.success', color: 'green' },
  failed: { label: '失败', labelKey: 'common.cronLogStatus.failed', color: 'red' },
  timeout: { label: '超时', labelKey: 'common.cronLogStatus.timeout', color: 'orange' }
}
