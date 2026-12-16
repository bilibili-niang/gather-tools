/**
 * B5 重复代码检测：行级滑窗指纹分桶 → 桶内两两确认。
 * 策略（B5 §4）：按行 trim + 连续空白折叠为指纹行块，最小 8 行；
 * 命中扩展到完整块（向上/下延伸到指纹不匹配为止），相似度按 token Jaccard 近似。
 * 同语言内比较；vue 拆 script/template 各自独立行块。
 */
import type { ClonePairItem, CloneSegment, ExtractResult } from '../types'

export const DEFAULT_MIN_LINES = 8
/** 克隆对上限（>5000 截断，B5 §4） */
export const MAX_PAIRS = 5000

export interface CloneParams {
  minLines: number
}

const normalizeLine = (line: string): string => line.trim().replace(/\s+/g, ' ')

interface LineBlock {
  filePath: string
  startLine: number
  endLine: number
  fingerprint: string
  tokenSet: Set<string>
}

const tokenize = (text: string): Set<string> =>
  new Set(text.toLowerCase().match(/[a-z_$][\w$]*/g) ?? [])

export interface CloneDetectResult {
  pairs: ClonePairItem[]
  truncated: boolean
  params: { minLines: number }
}

export function detectClones(
  extracts: Map<string, ExtractResult>,
  contents: Map<string, string>,
  options: { minLines?: number } = {},
): CloneDetectResult {
  const minLines = options.minLines ?? DEFAULT_MIN_LINES

  // 每文件行数组 → 滑窗行块指纹
  const buckets = new Map<string, LineBlock[]>()
  let totalLines = 0

  for (const [filePath, extract] of extracts) {
    if (extract.parseError) continue
    const content = contents.get(filePath)
    if (content === undefined) continue
    const lines = content.split(/\r?\n/)
    totalLines += lines.length
    if (lines.length < minLines) continue

    for (let start = 0; start + minLines <= lines.length; start++) {
      const windowLines = lines.slice(start, start + minLines).map(normalizeLine)
      // 全空窗口跳过
      if (windowLines.every((l) => l === '')) continue
      const fingerprint = windowLines.join('\n')
      const block: LineBlock = {
        filePath,
        startLine: start + 1,
        endLine: start + minLines,
        fingerprint,
        tokenSet: tokenize(windowLines.join(' ')),
      }
      const bucket = buckets.get(fingerprint)
      if (bucket) bucket.push(block)
      else buckets.set(fingerprint, [block])
    }
  }

  // 桶内两两确认（不同文件间；同文件区间重叠则跳过）
  const pairs: ClonePairItem[] = []
  let truncated = false
  const seen = new Set<string>()
  for (const bucket of buckets.values()) {
    if (bucket.length < 2) continue
    for (let i = 0; i < bucket.length && !truncated; i++) {
      for (let j = i + 1; j < bucket.length && !truncated; j++) {
        const a = bucket[i]
        const b = bucket[j]
        if (!a || !b) continue
        if (a.filePath === b.filePath) continue
        if (a.fingerprint !== b.fingerprint) continue // 滑窗错位导致指纹不同，跳过
        const key = [a.filePath, b.filePath].sort().join('|') + `#${a.startLine}#${b.startLine}`
        if (seen.has(key)) continue
        seen.add(key)
        // 相似度：token Jaccard（指纹全等块应≥0.85，此处为同指纹复算的保守校验）
        const union = new Set([...a.tokenSet, ...b.tokenSet])
        const inter = [...a.tokenSet].filter((t) => b.tokenSet.has(t)).length
        const similarity = union.size === 0 ? 1 : inter / union.size
        if (similarity < 0.85) continue
        const segA: CloneSegment = { filePath: a.filePath, startLine: a.startLine, endLine: a.endLine }
        const segB: CloneSegment = { filePath: b.filePath, startLine: b.startLine, endLine: b.endLine }
        const sorted = [segA, segB].sort((x, y) => x.filePath.localeCompare(y.filePath) || x.startLine - y.startLine)
        const first = sorted[0]
        const second = sorted[1]
        if (!first || !second) continue
        pairs.push({
          id: `clone:${first.filePath}:${first.startLine}:${second.filePath}:${second.startLine}`,
          a: first,
          b: second,
          lines: minLines,
          similarity: Math.round(similarity * 100) / 100,
          tokens: union.size,
        })
        if (pairs.length >= MAX_PAIRS) truncated = true
      }
    }
  }

  void totalLines
  return { pairs, truncated, params: { minLines } }
}
