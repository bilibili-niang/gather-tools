/**
 * 日志节流工具（日志治理 2026-11-18）：同 key 在时间窗口内只放行首条，其余丢弃。
 *
 * 背景：app_log 双写库后，「循环/高频路径逐条 error/warn」会在源不稳定时刷屏
 * （实锤：未注册表清理日刷 26 条 error、慢请求爬虫日刷 37 条 warn）。
 * 用法：warnThrottled(key, windowMs, () => message) —— key 相同且窗口未过则静默，
 * 窗口首条照常记录。纯进程内存 Map，容量上限防泄漏（超限清最旧）。
 */
import { warn } from '@/config/log4j'

const MAX_KEYS = 2000
const lastSeen = new Map<string, number>()

/** 窗口节流：窗口内首次返回 true（调用方记日志），后续 false（静默） */
export const shouldLog = (key: string, windowMs: number): boolean => {
  const now = Date.now()
  const seen = lastSeen.get(key)
  if (seen !== undefined && now - seen < windowMs) return false
  // 容量保护：超限清最旧（防扫描器海量 key 撑爆内存）
  if (lastSeen.size >= MAX_KEYS) {
    const oldest = [...lastSeen.entries()].sort((a, b) => a[1] - b[1])[0]
    if (oldest) lastSeen.delete(oldest[0])
  }
  lastSeen.set(key, now)
  return true
}

/** 节流 warn：同 key 窗口内只记首条（日志治理统一入口，与直接 warn 同签名习惯） */
export const warnThrottled = (key: string, windowMs: number, message: string) => {
  if (shouldLog(key, windowMs)) warn(message)
}
