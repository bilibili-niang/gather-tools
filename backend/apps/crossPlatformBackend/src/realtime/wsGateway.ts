import type { IncomingMessage, Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { isAllowedEventKey } from './eventKey'
import type { RealtimeClientMessage, RealtimeServerMessage } from './protocol'
import type { RealtimeEventBus } from './eventBus'
import { SubscriptionRegistry } from './subscriptionRegistry'

export interface RealtimeSession {
  userId: string
}

export interface RealtimeGatewayOptions {
  path?: string
  heartbeatMs?: number
  authorizeConnection: (request: IncomingMessage) => Promise<RealtimeSession | null>
  authorizeSubscription: (session: RealtimeSession, key: string) => Promise<boolean>
}

export class RealtimeWebSocketGateway {
  private readonly wss = new WebSocketServer({ noServer: true })
  private readonly registry = new SubscriptionRegistry()
  private readonly path: string
  private readonly heartbeatMs: number
  private readonly sockets = new Set<WebSocket>()
  private heartbeatTimer: NodeJS.Timeout | null = null
  private attachedServer: Server | null = null
  private closed = false

  constructor(private readonly bus: RealtimeEventBus, private readonly options: RealtimeGatewayOptions) {
    this.path = options.path || '/ws/realtime'
    this.heartbeatMs = options.heartbeatMs || 30000
  }

  attach(server: Server) {
    if (this.attachedServer) throw new Error('实时网关已经挂载')
    this.attachedServer = server
    server.on('upgrade', this.handleUpgrade)
    this.heartbeatTimer = setInterval(() => this.heartbeat(), this.heartbeatMs)
    this.heartbeatTimer.unref()
  }

  private readonly handleUpgrade = async (request: IncomingMessage, socket: any, head: Buffer) => {
    if (this.closed || new URL(request.url || '/', 'http://localhost').pathname !== this.path) {
      socket.destroy()
      return
    }
    const session = await this.options.authorizeConnection(request).catch(() => null)
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      socket.destroy()
      return
    }
    this.wss.handleUpgrade(request, socket, head, ws => {
      this.wss.emit('connection', ws, request, session)
    })
  }

  start() {
    this.wss.on('connection', this.handleConnection)
    return this
  }

  private readonly handleConnection = (socket: WebSocket, _request: IncomingMessage, session: RealtimeSession) => {
    this.sockets.add(socket)
    socket.on('message', data => void this.handleMessage(socket, session, data.toString()))
    socket.on('close', () => this.cleanup(socket))
    socket.on('error', () => this.cleanup(socket))
  }

  private async handleMessage(socket: WebSocket, session: RealtimeSession, raw: string) {
    let message: RealtimeClientMessage
    try {
      message = JSON.parse(raw)
    } catch {
      this.send(socket, { type: 'error', code: 'INVALID_MESSAGE', message: '消息格式无效' })
      return
    }
    if (message.type === 'pong') return
    if (!['subscribe', 'unsubscribe'].includes(message.type) || !Array.isArray(message.keys)) {
      this.send(socket, { type: 'error', requestId: (message as any).requestId, code: 'INVALID_MESSAGE', message: '订阅消息无效' })
      return
    }
    const accepted: string[] = []
    for (const key of message.keys.slice(0, 50)) {
      if (!isAllowedEventKey(key) || !(await this.options.authorizeSubscription(session, key))) continue
      if (message.type === 'subscribe') {
        const unsubscribe = this.bus.subscribe(key, event => this.send(socket, event))
        if (this.registry.add(socket, key, unsubscribe)) accepted.push(key)
        else unsubscribe()
      } else if (this.registry.remove(socket, key)) {
        accepted.push(key)
      }
    }
    this.send(socket, { type: message.type === 'subscribe' ? 'subscribed' : 'unsubscribed', requestId: message.requestId, keys: accepted })
  }

  private heartbeat() {
    for (const socket of this.sockets) {
      if (socket.readyState !== WebSocket.OPEN) {
        this.cleanup(socket)
        continue
      }
      this.send(socket, { type: 'ping', timestamp: Date.now() })
    }
  }

  private send(socket: WebSocket, message: RealtimeServerMessage) {
    if (socket.readyState !== WebSocket.OPEN) return
    try {
      socket.send(JSON.stringify(message), error => {
        if (error) this.cleanup(socket)
      })
    } catch {
      this.cleanup(socket)
    }
  }

  private cleanup(socket: WebSocket) {
    this.sockets.delete(socket)
    for (const key of this.registry.keys(socket)) this.registry.remove(socket, key)
    this.registry.removeAll(socket)
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close()
  }

  async close() {
    if (this.closed) return
    this.closed = true
    if (this.attachedServer) this.attachedServer.off('upgrade', this.handleUpgrade)
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
    for (const socket of [...this.sockets]) this.cleanup(socket)
    await new Promise<void>(resolve => {
      if (!this.wss.clients.size) {
        resolve()
        return
      }
      this.wss.close(() => resolve())
    })
    await this.bus.close()
  }
}
