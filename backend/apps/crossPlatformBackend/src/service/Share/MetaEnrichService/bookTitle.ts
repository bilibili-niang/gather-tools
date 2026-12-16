/**
 * 电子书标题形态判定与查询清洗（2026-12-02）
 *
 * 纯函数模块：零 DB / 零网络依赖、不引入 Sequelize 依赖图。
 * 入库分流（MetaEnrichService.enrichForIngest）与存量 notFound 修复脚本共用此处的
 * 同一套正则，禁止两边各写一份导致口径漂移。
 */

/** 电子书格式标记（与书名号组合是电子书标题的强信号，防把影视误判成书） */
const EBOOK_FORMAT_RE = /azw3|epub|mobi|pdf|azw|djvu|txt/i
const EBOOK_FORMAT_TOKEN_RE = /\b(?:azw3|epub|mobi|pdf|azw|djvu|txt)\b/gi
const EBOOK_FORMAT_GROUP_RE = /[（(][^）)]*\b(?:azw3|epub|mobi|pdf|azw|djvu|txt)\b[^）)]*[）)]?/gi

/**
 * 标题形态判定电子书：必须同时命中书名号《》与电子书格式标记。
 * 保守策略（宁漏勿误）：不加「全集/丛书」等弱信号，避免影视资源误判成书走错源。
 */
export function isBookLikeTitle(title: string): boolean {
  const text = String(title ?? '')
  return /《[^》]+》/u.test(text) && EBOOK_FORMAT_RE.test(text)
}

/** 兼容别名：治本改动初版导出名，与 isBookLikeTitle 同一实现（无重复正则） */
export const inferBookByTitle = isBookLikeTitle

/**
 * 书籍搜索词清洗：去书名号、剥「（azw3+epub+mobi+pdf）」格式尾巴与散落格式标记，
 * 产出可送 Google Books / 豆瓣的干净 query（原样送必 miss）。
 */
export function cleanBookQuery(title: string): string {
  const raw = String(title ?? '')
  const cleaned = raw
    .replace(/[《》]/gu, ' ')
    .replace(EBOOK_FORMAT_GROUP_RE, ' ')
    .replace(EBOOK_FORMAT_TOKEN_RE, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  // 清洗后无有效字符 → 返回空串（调用方据此记 no_query / 跳过），绝不把格式噪声原文当书名
  return cleaned
}

/** 兼容别名：治本改动初版导出名，与 cleanBookQuery 同一实现（无重复正则） */
export const cleanBookQueryTitle = cleanBookQuery
