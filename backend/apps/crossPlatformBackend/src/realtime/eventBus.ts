import { randomUUID } from 'node:crypto'
import type { RealtimeEvent, RealtimePublishEvent } from './protocol'

export type RealtimeListener = (event: RealtimeEvent) => void | Promise<void>

export interface RealtimeEventBus {
  publish<T>(event: RealtimePublishEvent<T>): Promise<RealtimeEvent<T>>
  subscribe(key: string, listener: RealtimeListener): () => void
  close(): Promise<void>
}

export class InMemoryRealtimeEventBus implements RealtimeEventBus {
  private readonly listeners = new Map<string, Set<RealtimeListener>>()
  private readonly sequences = new Map<string, number>()
  private closed = false

  async publish<T>({ key, data }: RealtimePublishEvent<T>) {
    if (this.closed) throw new Error('实时事件总线已关闭')
    const event: RealtimeEvent<T> = {
      type: 'event',
      key,
      eventId: randomUUID(),
      sequence: (this.sequences.get(key) || 0) + 1,
      timestamp: Date.now(),
      data
    }
    this.sequences.set(key, event.sequence)
    const listeners = [...(this.listeners.get(key) || [])]
    await Promise.all(listeners.map(async listener => {
      try {
        await listener(event)
      } catch {
        // 单个监听器异常不影响其他订阅者
      }
    }))
    return event
  }

  subscribe(key: string, listener: RealtimeListener) {
    if (this.closed) throw new Error('实时事件总线已关闭')
    const listeners = this.listeners.get(key) || new Set<RealtimeListener>()
    listeners.add(listener)
    this.listeners.set(key, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.listeners.delete(key)
    }
  }

  async close() {
    this.closed = true
    this.listeners.clear()
  }
}

export const realtimeEventBus = new InMemoryRealtimeEventBus()
