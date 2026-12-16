/**
 * HTML 文案兜底探测器：服务端渲染页面的失效/有效文案匹配。
 *
 * 只服务没有 API 级探测器的平台（PAN_115 / PAN_123 / LANZOU / 未知）。
 * 夸克/阿里/百度均有专属 API 探测器，不会走到这里。
 *
 * ⚠️ 已知能力边界（2026-09-06 实测）：
 * - 阿里分享页为前端渲染骨架（Node 侧无法解析），SSR 零信号时如实 ERROR。
 * - 其它 SSR 兜底文案匹配依赖平台分享页公开 HTML，平台改版后可能漂移。
 */

import { LINK_STATUS } from '@/config/shareEnums'
import { fetchWithTimeout } from '@/utils/httpFetch'
import type { ProberProbeOptions, ProberProbeResult } from './types'

const TIMEOUT_MS = 12_000

interface PlatformRule {
  /** 命中 → 资源失效 */
  invalidTexts: string[]
  /** 命中 → 资源有效（如提取码页 = 分享存在） */
  validTexts: string[]
  /** 命中 → 触发风控/安全验证，无法判定 */
  riskTexts: string[]
}

/** 平台规则表：文案匹配基于各网盘分享页公开 HTML，平台改版后可能漂移 */
const RULES: Partial<Record<string, PlatformRule>> = {
  BAIDU: {
    invalidTexts: [
      '分享的文件已经被取消', '分享的文件已经被删除', '你访问的页面不存在', '链接不存在',
      '分享不存在', '内容违规', '涉及侵权', '此链接分享内容因涉嫌违规',
    ],
    validTexts: ['输入提取码', '百度网盘-分享', '分享文件'],
    riskTexts: ['百度安全验证', '安全验证'],
  },
  PAN_115: {
    invalidTexts: ['分享不存在', '链接已失效', '分享已取消', '分享已过期'],
    validTexts: ['访问码'],
    riskTexts: [],
  },
  PAN_123: {
    invalidTexts: ['分享不存在', '分享已取消', '链接已失效', '分享已过期'],
    validTexts: [],
    riskTexts: [],
  },
  LANZOU: {
    invalidTexts: ['文件取消分享了', '文件不存在', '链接错误', 'page is not exist', '页面不存在', '文件已删除'],
    validTexts: [],
    riskTexts: [],
  },
}

/** HTML 零信号时的平台定制提示（默认文案兜底） */
const NO_SIGNAL_HINTS: Partial<Record<string, string>> = {
  ALIYUN: '阿里分享页为纯前端渲染（SSR 无差异信号），服务端无法判定死活，需人工核验',
}

async function fetchHtml(url: string): Promise<{ status: number; finalUrl: string; html: string }> {
  const res = await fetchWithTimeout(url, TIMEOUT_MS, { headers: { accept: 'text/html,application/xhtml+xml' } })
  return { status: res.status, finalUrl: res.url, html: await res.text() }
}

function extractTitle(html: string): string | null {
  const m = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)
  return m ? m[1].trim() : null
}

function matchFirst(text: string, keywords: string[]): string | null {
  return keywords.find(k => text.includes(k)) || null
}

export async function htmlFallbackProbe(url: string, platform: string, _opts: ProberProbeOptions): Promise<ProberProbeResult> {
  const startedAt = Date.now()
  const rule = RULES[platform]
  const base = {
    title: null as string | null,
    fileCount: null,
    tree: null,
    totalSize: null,
    truncated: false,
    httpStatus: null as number | null,
    finalUrl: null as string | null,
    htmlLength: 0,
  }

  let html = ''
  try {
    const page = await fetchHtml(url)
    base.httpStatus = page.status
    base.finalUrl = page.finalUrl
    base.htmlLength = page.html.length
    html = page.html
    if (page.status === 404 || page.status === 410) {
      return { ...base, linkStatus: LINK_STATUS.INVALID, reason: `HTTP ${page.status}`, elapsedMs: Date.now() - startedAt }
    }
  } catch (err: any) {
    return {
      ...base,
      linkStatus: LINK_STATUS.ERROR,
      reason: err?.name === 'AbortError' ? `请求超时(${TIMEOUT_MS / 1000}s)` : `网络错误: ${err?.message || err}`,
      elapsedMs: Date.now() - startedAt,
    }
  }

  const title = extractTitle(html)

  // 风控/验证页 → 无法判定（不能当失效处理）
  const risk = rule ? matchFirst(html, rule.riskTexts) : null
  if (risk) {
    return { ...base, title, linkStatus: LINK_STATUS.ERROR, reason: `触发风控/验证页（命中文案「${risk}」）`, elapsedMs: Date.now() - startedAt }
  }

  // 失效文案
  const invalid = rule ? matchFirst(html, rule.invalidTexts) : null
  if (invalid) {
    return { ...base, title, linkStatus: LINK_STATUS.INVALID, reason: `命中失效文案「${invalid}」`, elapsedMs: Date.now() - startedAt }
  }

  // 有效特征（提取码页 = 分享存在；仅对配了 validTexts 的平台生效）
  const valid = rule ? matchFirst(html, rule.validTexts) || matchFirst(title || '', rule.validTexts) : null
  if (valid) {
    return { ...base, title, linkStatus: LINK_STATUS.VALID, reason: `命中有效特征「${valid}」`, elapsedMs: Date.now() - startedAt }
  }

  // 兜底：HTML 零信号（纯前端渲染 / 平台未适配）
  const hint = rule
    ? NO_SIGNAL_HINTS[platform] || '页面无特征文案（可能为纯前端渲染），建议人工核验'
    : '该平台未适配内容解析，仅凭 HTTP 状态无法判定'
  return { ...base, title, linkStatus: LINK_STATUS.ERROR, reason: hint, elapsedMs: Date.now() - startedAt }
}
