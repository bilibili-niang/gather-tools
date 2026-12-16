/**
 * vitest 跨测试隔离 setup
 *
 * 为什么需要这个文件：
 * jsdom 23 + vitest 1.6.1 + Object.defineProperty(document, 'head', ...) 三者组合下：
 * 把 document.head 自定义为 null 后，再 defineProperty(document, 'head', originalDescriptor)
 * 还原时，jsdom 不会真正还原 native getter，导致后续 case 看到 document.head === null。
 *
 * 解决：
 *   - beforeEach：兜底恢复 document.head（防止上一个 case 残留 null）
 *   - afterEach：兜底恢复 document.head
 *
 * 文档：.docs/06-23/useSeoMeta单元测试跑通记录.md
 */
import { JSDOM } from 'jsdom'
import { afterEach, beforeEach } from 'vitest'

// 缓存一份 fresh jsdom document
let freshDocument: Document | null = null
const ensureFreshDocument = (): Document => {
  if (!freshDocument) {
    const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>')
    freshDocument = dom.window.document
  }
  return freshDocument
}

/**
 * 把 document.head 强制还原为 fresh head
 */
const restoreHeadSafely = () => {
  if (typeof document === 'undefined') return
  if (!document.head) {
    const fresh = ensureFreshDocument()
    try {
      Object.defineProperty(document, 'head', {
        configurable: true,
        get: () => fresh.head
      })
    } catch {
      /* jsdom 锁死 */
    }
  }
}

beforeEach(() => {
  restoreHeadSafely()
})

afterEach(() => {
  restoreHeadSafely()
})