/**
 * 轻量埋点（本地诊断用，零上报——隐私铁律「文件内容永不出机器」的姊妹条款：
 * 行为数据也不出机器）。内存环形缓冲，设置页「导出诊断」拷 JSON。
 *
 * 事件契约：{ t: 毫秒时间戳, type, ...fields }
 */

export type TelemetryEvent =
  | { type: 'open'; path: string; ms: number; kind: string }
  | { type: 'search'; ms: number; hits: number }
  | { type: 'tab-switch'; from: string; to: string }
  | { type: 'theme-change'; theme: string }

const BUFFER_MAX = 200
const buffer: (TelemetryEvent & { t: number })[] = []

export function track(event: TelemetryEvent): void {
  buffer.push({ t: Date.now(), ...event })
  if (buffer.length > BUFFER_MAX) buffer.shift()
}

/** 导出诊断 JSON（设置页「导出诊断」→ 剪贴板） */
export function dumpTelemetry(): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), events: buffer }, null, 2)
}

export function telemetryCount(): number {
  return buffer.length
}
