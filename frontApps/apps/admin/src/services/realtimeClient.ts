// 消息结构真源在 @zandian/contracts（C02 契约治理延续，2026-11-18）；
// 此处 re-export 保持 @/services/realtimeClient 的原导入路径不被 5 个消费点改动。
import type { RealtimeEvent } from '@zandian/contracts'
export type { RealtimeEvent } from '@zandian/contracts'

// 消费点会传入 RealtimeEvent<具体payload>，函数参数逆变下需放宽为 any 保持兼容
// （契约真源仍用 unknown 保证严格；此处仅客户端 handler 签名）
type Listener = (event: RealtimeEvent<any>) => void

class RealtimeClient {
  private ws: WebSocket | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private manualDisconnect = false
  private readonly listeners = new Map<string, Set<Listener>>()
  private readonly subscribedKeys = new Set<string>()
  private state: 'idle' | 'connecting' | 'open' | 'closed' = 'idle'

  connect() {
    // CLOSING 也直接复用：等 onclose 触发后再走重连，避免旧连接未关闭时又开新连接
    if (this.ws && this.ws.readyState !== WebSocket.CLOSED) return
    this.manualDisconnect = false
    this.state = 'connecting'
    const raw = localStorage.getItem('Blade-Auth') || ''
    const token = raw.replace(/^Bearer\s+/i, '')
    const configuredBase = (import.meta as any).env?.VITE_APP_REQUEST_BASE_URL || (import.meta as any).env?.VITE_APP_BASE_API
    const base = configuredBase && /^https?:\/\//.test(configuredBase) ? configuredBase : window.location.origin
    const url = new URL(base.replace(/^http/, 'ws').replace(/\/$/, '') + '/ws/realtime')
    if (token) url.searchParams.set('token', token)
    this.ws = new WebSocket(url.toString())
    this.ws.onopen = () => {
      this.state = 'open'
      this.sendSubscription('subscribe', [...this.subscribedKeys])
    }
    this.ws.onmessage = event => this.handleMessage(event.data)
    this.ws.onclose = () => {
      this.state = 'closed'
      this.ws = null
      if (!this.manualDisconnect) this.scheduleReconnect()
    }
    this.ws.onerror = () => undefined
  }

  disconnect() {
    this.manualDisconnect = true
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    this.ws?.close()
    this.ws = null
    this.state = 'idle'
  }

  subscribe(key: string, listener: Listener) {
    const set = this.listeners.get(key) || new Set<Listener>()
    set.add(listener)
    this.listeners.set(key, set)
    const wasSubscribed = this.subscribedKeys.has(key)
    this.subscribedKeys.add(key)
    this.connect()
    if (!wasSubscribed) this.sendSubscription('subscribe', [key])
    return () => this.unsubscribe(key, listener)
  }

  unsubscribe(key: string, listener: Listener) {
    const set = this.listeners.get(key)
    if (!set) return
    set.delete(listener)
    if (set.size === 0) {
      this.listeners.delete(key)
      this.subscribedKeys.delete(key)
      this.sendSubscription('unsubscribe', [key])
    }
  }

  getState() {
    return this.state
  }

  private sendSubscription(type: 'subscribe' | 'unsubscribe', keys: string[]) {
    if (!keys.length || this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify({ type, keys }))
  }

  private handleMessage(raw: string) {
    let message: any
    try { message = JSON.parse(raw) } catch { return }
    if (message.type === 'ping') {
      this.ws?.send(JSON.stringify({ type: 'pong' }))
      return
    }
    if (message.type !== 'event' || !message.key) return
    for (const listener of [...(this.listeners.get(message.key) || [])]) listener(message)
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, 3000)
  }
}

// 模块可能被 Vite HMR 重新执行；实例挂到 window 上跨热更新复用，
// 避免旧实例的 WS 连接无人清理、开发期连接越积越多（多条 WS 连接的根因）。
// 注意：这里不能引用 import.meta.hot —— 未注册 accept 的模块一旦引用它，
// Vite 会注入热更新上下文并以 ?t 版本重拉本模块，报
// "does not provide an export named 'realtimeClient'" 打断页面
const holder = globalThis as any
holder.__adminRealtimeClient ??= new RealtimeClient()
export const realtimeClient: RealtimeClient = holder.__adminRealtimeClient
