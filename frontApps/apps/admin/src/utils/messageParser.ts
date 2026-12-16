/**
 * messageParser - 消息盒子任务明细行解析器
 *
 * 自 MessageBell/index.tsx 抽出（原 ~40 行纯逻辑困在渲染组件内不可单测）。
 * 后端 app_log 的 message 是「中文措辞 + key=value」字符串协议（非结构化 JSON），
 * 本解析器把一行日志拆成四类结构化行供 MessageBell 渲染：
 *   - start  ：任务启动行（「任务启动 / 已开始」措辞）
 *   - finish ：任务完成行（「任务完成 / 导入完成 / 刮削完成 / 检测完成 / 刷新完成」措辞）
 *   - item   ：单条进度行（「[序号/总数] id=xxx platform=... updated=...」形态）
 *   - raw    ：以上皆非，原样展示
 *
 * ⚠️ 协议本身不改（改协议需后端联动）；后端若改中文措辞，对应分支会静默降级为 raw 行——
 * 所有协议正则集中在本文件常量区，措辞/键名变更时只改这里。
 */

/** 明细行结构化结果（kind 判别联合） */
export interface ParsedLogLine {
  kind: 'start' | 'finish' | 'item' | 'raw'
  /** item 行：序号「当前/总数」 */
  no?: string
  /** item 行：裸资源 id */
  id?: string
  /** item 行：网盘平台标识 */
  platform?: string
  /** item 行：是否已建文件树 */
  updated?: boolean
  /** item 行：文件数量（原始字符串，可能为 '-'/'null'） */
  fileCount?: string
  /** item 行：失败/跳过原因 */
  reason?: string
  /** 剥离结构字段后的剩余正文 */
  text: string
}

// ============ 协议正则常量（全部集中于此，禁止在渲染组件里散写） ============

/** 任务启动行措辞 */
const START_LINE_PATTERN = /任务启动|已开始/
/** 任务完成行措辞 */
const FINISH_LINE_PATTERN = /任务完成|导入完成|刮削完成|检测完成|刷新完成/
/** 单条进度行：[当前/总数]（可选 id=token）其余为 kv 串 */
const ITEM_LINE_PATTERN = /\[(\d+)\/(\d+)\]\s*(?:id=(\S+)\s*)?(.*)$/
/** reason= 单独提取（值可含空格，取到行尾） */
const REASON_PATTERN = /reason=(.*)$/
/** start/finish 行的中文措辞前缀（剥掉后取正文） */
const START_PREFIX_PATTERN = /^.*?(任务启动|已开始)\s*/
const FINISH_PREFIX_PATTERN = /^.*?完成\s*/
/** 行内 jobId=xxx 尾巴（回执冗余字段，不展示） */
const JOB_ID_TAIL_PATTERN = /jobId=\S+\s*/
/** kv 提取（值不含空格的键） */
const kvPattern = (key: string) => new RegExp(`${key}=(\\S+)`)
/** 已单独成 chip 的残余 kv 键（清洗出纯正文），按序清理 */
const LEFTOVER_KEY_PATTERNS: RegExp[] = [
  /platform=\S+/g,
  /updated=\S+/g,
  /fileCount=\S+/g,
  /truncated=\S+/g,
  /reason=.*$/g
]

/**
 * 解析一行任务日志为结构化行。
 * 纯函数（无组件状态依赖），MessageBell 渲染与单测共用。
 */
export const parseLogLine = (message: string): ParsedLogLine => {
  if (START_LINE_PATTERN.test(message)) {
    return {
      kind: 'start',
      text: message.replace(START_PREFIX_PATTERN, '').replace(JOB_ID_TAIL_PATTERN, '').trim()
    }
  }
  if (FINISH_LINE_PATTERN.test(message)) {
    return {
      kind: 'finish',
      text: message.replace(FINISH_PREFIX_PATTERN, '').replace(JOB_ID_TAIL_PATTERN, '').trim()
    }
  }
  const m = ITEM_LINE_PATTERN.exec(message)
  if (m) {
    const rest = m[4] || ''
    const kv = (key: string) => kvPattern(key).exec(rest)?.[1]
    const reason = REASON_PATTERN.exec(rest)?.[1] ?? ''
    const leftover = LEFTOVER_KEY_PATTERNS.reduce((acc, pattern) => acc.replace(pattern, ''), rest).trim()
    return {
      kind: 'item',
      no: `${m[1]}/${m[2]}`,
      id: m[3],
      platform: kv('platform'),
      updated: kv('updated') === 'true',
      fileCount: kv('fileCount'),
      reason,
      text: leftover
    }
  }
  return { kind: 'raw', text: message }
}
