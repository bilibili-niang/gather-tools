/**
 * ruleStack 检查点缓存（设计文档 §4：本方案扛大文件的关键细节）
 *
 * - 每 `CHECKPOINT_LINES` 行存一个行末 StateStack 快照（栈是不可变链表，快照 = 引用，零拷贝）
 * - 跳到第 N 行：从最近检查点续跑几十行，而非从文件头跑十万行
 * - 检查点 LRU 上限防无限增长（快照本身廉价，但长期会话仍需封顶）
 */

/** 检查点间隔（设计文档：每 500 行） */
export const CHECKPOINT_LINES = 500

/** 快照 LRU 上限 */
const MAX_CHECKPOINTS = 64

export interface RuleStackLike {
  /** 栈深度（LRU 淘汰与测试断言用；真实 StateStack 是不可变链表，这里只要求引用语义） */
  readonly depth: number
}

export class RuleStackCache {
  /** 检查点行号 → 行末栈（插入序即行号序，LRU 用 Map 迭代序实现） */
  private checkpoints = new Map<number, RuleStackLike>()
  /** 最近 tokenize 行的行末栈（顺序前进免重算） */
  private lineEnds = new Map<number, RuleStackLike>()
  /** lineEnds 缓存上限（行末栈逐行增长，只保留最近窗口） */
  private readonly lineEndsLimit: number

  constructor(lineEndsLimit = 2 * CHECKPOINT_LINES) {
    this.lineEndsLimit = lineEndsLimit
  }

  /** 记录某行 tokenize 完成后的栈 */
  rememberLineEnd(lineNo: number, stack: RuleStackLike): void {
    this.lineEnds.set(lineNo, stack)
    if (this.lineEnds.size > this.lineEndsLimit) {
      const oldest = this.lineEnds.keys().next().value
      if (oldest !== undefined) this.lineEnds.delete(oldest)
    }
    if (lineNo > 0 && (lineNo + 1) % CHECKPOINT_LINES === 0) {
      this.insertCheckpoint(lineNo, stack)
    }
  }

  private insertCheckpoint(lineNo: number, stack: RuleStackLike): void {
    if (this.checkpoints.has(lineNo)) this.checkpoints.delete(lineNo)
    this.checkpoints.set(lineNo, stack)
    if (this.checkpoints.size > MAX_CHECKPOINTS) {
      const oldest = this.checkpoints.keys().next().value
      if (oldest !== undefined) this.checkpoints.delete(oldest)
    }
  }

  /** 顺序前进：上一行的末态（不在窗口内返回 null） */
  lineEndOf(lineNo: number): RuleStackLike | null {
    return this.lineEnds.get(lineNo) ?? null
  }

  /**
   * 跳转续跑：≤ target 的最近检查点（含行号与栈）；
   * 没有任何可用检查点返回 null（调用方从文件头/初始栈续跑）
   */
  nearestCheckpointBefore(targetLine: number): { line: number; stack: RuleStackLike } | null {
    let best: { line: number; stack: RuleStackLike } | null = null
    for (const [line, stack] of this.checkpoints) {
      if (line < targetLine && (best === null || line > best.line)) {
        best = { line, stack }
      }
    }
    return best
  }

  /** 跳转后清理目标行之前的行末态缓存（已无用） */
  trimBefore(lineNo: number): void {
    for (const key of this.lineEnds.keys()) {
      if (key < lineNo) this.lineEnds.delete(key)
    }
  }

  clear(): void {
    this.checkpoints.clear()
    this.lineEnds.clear()
  }

  checkpointCount(): number {
    return this.checkpoints.size
  }
}
