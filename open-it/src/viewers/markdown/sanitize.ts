/**
 * Markdown 公共消毒层（ADR-006：DOMPurify 强制消毒，不可信文件 XSS 防线）
 *
 * 任何解析器的输出都必须过这里，无绕过路径。
 */

import DOMPurify from 'dompurify'

/** 消毒配置：默认策略已移除 script/事件处理器；额外禁 iframe/form/object/embed */
const SANITIZE_CONFIG = {
  FORBID_TAGS: ['iframe', 'form', 'object', 'embed', 'style'],
  FORBID_ATTR: ['onerror', 'onclick', 'onload', 'style'],
  ALLOW_DATA_ATTR: false,
}

export function sanitizeHtml(html: string): string {
  return DOMPurify.sanitize(html, SANITIZE_CONFIG)
}
