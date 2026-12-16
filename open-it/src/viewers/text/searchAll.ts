/**
 * 全文搜索流式迭代（M3：设计文档 §6，GB 级全文搜索秒级）
 *
 * 生成器逐轮调 searchSession（budget 字节/轮）直到 done，消费方按需中止。
 */

import { searchSession } from '@/services/bridge'
import type { SearchHit, SearchResult } from '@open-it/types'

export interface SearchProgress {
  hits: SearchHit[]
  scannedTo: number
  done: boolean
}

/** 搜索会话句柄（重复搜索前需要能终止旧迭代） */
export class SearchSessionRunner {
  private query: string
  private sessionId: number
  private budget: number
  private maxPerRound: number
  private pos = 0
  private aborted = false

  total = 0

  constructor(sessionId: number, query: string, budget = 16 * 1024 * 1024, maxPerRound = 200) {
    this.sessionId = sessionId
    this.query = query
    this.budget = budget
    this.maxPerRound = maxPerRound
  }

  abort(): void {
    this.aborted = true
  }

  isAborted(): boolean {
    return this.aborted
  }

  /** 逐轮推进；done 时 resolve false 表示已扫完 */
  async nextRound(): Promise<SearchProgress> {
    if (this.aborted) {
      return { hits: [], scannedTo: this.pos, done: true }
    }
    const r: SearchResult = await searchSession(this.sessionId, this.query, this.pos, this.budget, this.maxPerRound)
    this.pos = r.scannedTo
    this.total += r.hits.length
    return { hits: r.hits, scannedTo: r.scannedTo, done: r.done }
  }
}
