/**
 * 虚拟滚动纯计算（设计文档 §5：等高行网格 + 绝对定位行容器，DOM 常驻 ~60 行循环复用）
 *
 * 全部为纯函数，不触 DOM——这是 GB 级日志 60fps 滚动的数学核心。
 */

export interface VirtualScrollState {
  /** 行高 px（含行间距；等宽字体等高行） */
  lineHeight: number
  /** 可视区高度 px */
  viewportHeight: number
  scrollTop: number
  /** 已知总行数（索引渐进建立时该值增长，容器高度随之增长） */
  totalLines: number
  /** 预取行数（视口外上下各多渲染的行数，对应协议「预取 ±1 屏」） */
  overscanLines: number
}

export interface VisibleRange {
  /** 起始行号（含） */
  start: number
  /** 结束行号（不含） */
  end: number
}

/** 当前滚动位置应渲染的行号区间（含 overscan，恒在 [0, totalLines) 内） */
export function visibleRange(s: VirtualScrollState): VisibleRange {
  const first = Math.floor(Math.max(0, s.scrollTop) / s.lineHeight)
  const viewportLines = Math.ceil(s.viewportHeight / s.lineHeight)
  const start = Math.max(0, first - s.overscanLines)
  const end = Math.min(s.totalLines, first + viewportLines + s.overscanLines)
  return { start, end: Math.max(start, end) }
}

/** 行号 → scrollTop（搜索跳转 / 滚动条定位） */
export function scrollTopForLine(line: number, lineHeight: number): number {
  return Math.max(0, line) * lineHeight
}

/** 行号区间的像素偏移（行容器 absolute top） */
export function offsetForLine(line: number, lineHeight: number): number {
  return Math.max(0, line) * lineHeight
}

/** 滚动容器总高（索引渐进增长时平滑拉长，不跳变） */
export function totalHeight(totalLines: number, lineHeight: number): number {
  return Math.max(0, totalLines) * lineHeight
}

/** 给定容器高度能容纳的行数（向上取整：半行也要渲染） */
export function linesInViewport(viewportHeight: number, lineHeight: number): number {
  return Math.ceil(Math.max(0, viewportHeight) / lineHeight)
}

/**
 * 横向虚拟化：超宽行只渲染视口列段（设计文档 §5）
 * 返回可见列窗口 [startCol, endCol)（按字符列估宽）
 */
export function visibleColumns(
  scrollLeft: number,
  viewportWidth: number,
  charWidth: number,
  maxLineLength: number,
): VisibleRange {
  const first = Math.floor(Math.max(0, scrollLeft) / charWidth)
  const cols = Math.ceil(viewportWidth / charWidth)
  const start = Math.max(0, first)
  const end = Math.min(maxLineLength, first + cols)
  return { start, end: Math.max(start, end) }
}
