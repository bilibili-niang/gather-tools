/**
 * 工作流模板插值器（2026-10-19 S2）
 * 全平台唯一一套 {{路径}} 语法：画布变量引用、节点模板、邮件模板占位符共用。
 * 路径解析支持 a.b.c / list[0].title / item.name（循环体）；未命中路径抛错（禁止兜底——
 * 变量缺失是配置错误，静默替换成空串会把错误延迟到更难排查的下游）。
 */

/** 点路径取值：a.b[0].c → 逐段下钻；任一段非对象/数组或键不存在 → undefined */
export const resolvePath = (root: unknown, path: string): unknown => {
  const segments = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean)
  let cur: unknown = root
  for (const seg of segments) {
    // 下钻途中命中 skipped 占位：整条路径按 marker 传播（f.text → marker → 引用解析为空串）
    if (isSkippedMarker(cur)) return cur
    if (cur === null || cur === undefined) return undefined
    if (Array.isArray(cur)) {
      const idx = Number(seg)
      if (!Number.isInteger(idx)) return undefined
      cur = cur[idx]
      continue
    }
    if (typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[seg]
  }
  return cur
}

export interface InterpolateOptions {
  /** 插值数据面：vars 展开 + item/index（循环体） */
  scope: Record<string, any>
  /** true=未命中路径抛错（默认，配置错误 fail fast）；false=保留原文（预览场景） */
  strict?: boolean
}

/** 引擎为 skipped 节点写入的 vars 占位：引用解析为空串（跳过≠错误——分支汇聚的既定契约） */
export const SKIPPED_MARKER = { __skipped: true }

const isSkippedMarker = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && (value as Record<string, unknown>).__skipped === true

/** 单值插值：整个字符串恰为一个 {{path}} 时返回原始值（保类型），否则字符串内替换 */
export const interpolateValue = (input: string, options: InterpolateOptions): any => {
  const { scope, strict = true } = options
  const full = input.match(/^\{\{([^}]+)\}\}$/)
  if (full) {
    const path = full[1].trim()
    const value = resolvePath(scope, path)
    if (isSkippedMarker(value)) return ''
    if (value === undefined) {
      if (strict) throw new Error(`变量引用未命中：{{${path}}}（检查上游节点是否产出该字段）`)
      return input
    }
    return value
  }
  return input.replace(/\{\{([^}]+)\}\}/g, (raw, path: string) => {
    const value = resolvePath(scope, path.trim())
    if (isSkippedMarker(value)) return ''
    if (value === undefined) {
      if (strict) throw new Error(`变量引用未命中：{{${path.trim()}}}`)
      return raw
    }
    if (value === null) return ''
    return typeof value === 'object' ? JSON.stringify(value) : String(value)
  })
}

/** 模板串插值（template 节点 / 邮件 subject 等纯文本场景） */
export const interpolateText = (template: string, scope: Record<string, any>): string => {
  const result = interpolateValue(template, { scope })
  return typeof result === 'string' ? result : String(result)
}

/** 配置对象深插值：对 config 的每个 string 值做插值，返回新对象（不改入参） */
export const interpolateConfig = <T extends Record<string, any>>(config: T, scope: Record<string, any>): T => {
  const out: Record<string, any> = {}
  for (const [k, v] of Object.entries(config)) {
    out[k] = typeof v === 'string' ? interpolateValue(v, { scope }) : v
  }
  return out as T
}
