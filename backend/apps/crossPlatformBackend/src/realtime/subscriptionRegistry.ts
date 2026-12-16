import type { WebSocket } from 'ws'
import type { } from './protocol'

export class SubscriptionRegistry<_TSession = unknown> {
  private readonly bySocket = new Map<WebSocket, Map<string, () => void>>()
  private readonly maxKeys: number

  constructor(maxKeys = 50) {
    this.maxKeys = maxKeys
  }

  add(socket: WebSocket, key: string, listener: () => void) {
    let subscriptions = this.bySocket.get(socket)
    if (!subscriptions) {
      subscriptions = new Map()
      this.bySocket.set(socket, subscriptions)
    }
    if (!subscriptions.has(key) && subscriptions.size >= this.maxKeys) return false
    subscriptions.get(key)?.()
    subscriptions.set(key, listener)
    return true
  }

  remove(socket: WebSocket, key: string) {
    const subscriptions = this.bySocket.get(socket)
    if (!subscriptions) return false
    const listener = subscriptions.get(key)
    if (!listener) return false
    subscriptions.delete(key)
    listener()
    if (subscriptions.size === 0) this.bySocket.delete(socket)
    return true
  }

  removeAll(socket: WebSocket) {
    const subscriptions = this.bySocket.get(socket)
    if (!subscriptions) return
    for (const listener of subscriptions.values()) listener()
    this.bySocket.delete(socket)
  }

  keys(socket: WebSocket) {
    return [...(this.bySocket.get(socket)?.keys() || [])]
  }
}
