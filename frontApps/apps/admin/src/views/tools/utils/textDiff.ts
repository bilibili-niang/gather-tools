// 文本行级 diff 内核（W2 text-diff，纯函数）
// 算法：经典 LCS 动态规划（O(n·m)），工具页输入规模（千行级）内即时返回

import { bridgeT } from '@pkg/utils'

export interface DiffRow {
  kind: 'same' | 'added' | 'removed'
  text: string
  /** 左侧行号（removed/same 有值） */
  leftNo: number
  /** 右侧行号（added/same 有值） */
  rightNo: number
}

/** 行级 diff；超过 3000 行任一侧直接抛错提示（DP 表 900 万格上限） */
export function diffLines(leftText: string, rightText: string): DiffRow[] {
  const toLines = (text: string): string[] => (text === '' ? [] : text.split('\n'))
  const left = toLines(leftText)
  const right = toLines(rightText)
  if (left.length > 3000 || right.length > 3000) {
    throw new Error(bridgeT('tools.ui.utils.text.tooLongLines'))
  }

  // LCS 长度表
  const dp: number[][] = Array.from({ length: left.length + 1 }, () => new Array<number>(right.length + 1).fill(0))
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      dp[i][j] = left[i] === right[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  // 回溯输出
  const rows: DiffRow[] = []
  let i = 0
  let j = 0
  let leftNo = 0
  let rightNo = 0
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      leftNo += 1
      rightNo += 1
      rows.push({ kind: 'same', text: left[i], leftNo, rightNo })
      i += 1
      j += 1
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      leftNo += 1
      rows.push({ kind: 'removed', text: left[i], leftNo, rightNo: 0 })
      i += 1
    } else {
      rightNo += 1
      rows.push({ kind: 'added', text: right[j], leftNo: 0, rightNo })
      j += 1
    }
  }
  while (i < left.length) {
    leftNo += 1
    rows.push({ kind: 'removed', text: left[i], leftNo, rightNo: 0 })
    i += 1
  }
  while (j < right.length) {
    rightNo += 1
    rows.push({ kind: 'added', text: right[j], leftNo: 0, rightNo })
    j += 1
  }
  return rows
}

/** 差异统计 */
export function diffStats(rows: DiffRow[]): { added: number; removed: number; unchanged: number } {
  return rows.reduce(
    (acc, row) => {
      acc[row.kind === 'added' ? 'added' : row.kind === 'removed' ? 'removed' : 'unchanged'] += 1
      return acc
    },
    { added: 0, removed: 0, unchanged: 0 }
  )
}
