/**
 * HTTP 请求节点：通用外部调用。响应解析按 Content-Type 契约（json → 解析，解析失败即错误；
 * 其余 → body 字符串）。外部域名遵循项目现实：公司网不可直连的外部 API 走既有 CF Workers 反代。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { interpolateText } from '../utils/template'

const MAX_TIMEOUT_SEC = 30

export const httpNode: NodeExecutor = {
  type: 'http',
  name: 'HTTP 请求',
  icon: 'Cloud',
  group: 'data',
  outputHint: '{ status, body, json? }（json 仅在响应为 JSON Content-Type 时存在）',
  configSchema: [
    {
      key: 'method',
      label: '方法',
      type: 'select',
      defaultValue: 'GET',
      options: ['GET', 'POST', 'PUT', 'DELETE'].map(v => ({ label: v, value: v }))
    },
    { key: 'url', label: 'URL', type: 'text', required: true, placeholder: '支持 {{引用}} 插值' },
    { key: 'headers', label: '请求头', type: 'textarea', placeholder: 'JSON 对象，如：\n{ "Authorization": "Bearer xxx" }' },
    { key: 'body', label: '请求体', type: 'textarea', placeholder: 'POST/PUT 时发送；支持 {{引用}} 插值' },
    { key: 'timeoutSec', label: '超时（秒）', type: 'number', defaultValue: 30, help: '硬上限 30s' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['url'])
    const url = interpolateText(String(ctx.config.url), ctx.vars)
    const method = String(ctx.config.method || 'GET').toUpperCase()
    const timeoutSec = Math.min(Number(ctx.config.timeoutSec || 30), MAX_TIMEOUT_SEC)
    let headers: Record<string, string> = {}
    if (ctx.config.headers) {
      const raw = interpolateText(String(ctx.config.headers), ctx.vars)
      try {
        headers = JSON.parse(raw)
      } catch {
        throw new NodeRunError(`请求头不是合法 JSON：${raw.slice(0, 120)}`)
      }
    }
    const body = method === 'GET' || ctx.config.body === undefined || ctx.config.body === ''
      ? undefined
      : interpolateText(String(ctx.config.body), ctx.vars)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutSec * 1000)
    const onAbort = () => controller.abort()
    ctx.signal.addEventListener('abort', onAbort, { once: true })
    try {
      const res = await fetch(url, {
        method,
        headers: body !== undefined ? { ...headers, 'Content-Type': headers['Content-Type'] || 'application/json' } : headers,
        body,
        signal: controller.signal
      })
      const text = await res.text()
      const contentType = res.headers.get('content-type') || ''
      const out: Record<string, any> = { status: res.status, body: text }
      if (contentType.includes('json')) {
        try {
          out.json = JSON.parse(text)
        } catch {
          throw new NodeRunError(`响应为 JSON Content-Type 但解析失败（前 200 字：${text.slice(0, 200)}）`)
        }
      }
      if (!res.ok) throw new NodeRunError(`HTTP ${res.status}：${text.slice(0, 200)}`)
      return out
    } catch (e: any) {
      if (controller.signal.aborted) throw new NodeRunError(ctx.signal.aborted ? '节点已取消' : `请求超时（${timeoutSec}s）`)
      throw e
    } finally {
      clearTimeout(timer)
      ctx.signal.removeEventListener('abort', onAbort)
    }
  }
}
