export interface LogEntry {
  id: number
  type: 'log' | 'info' | 'warn' | 'error' | 'debug'
  timestamp: number
  message: string
  args: unknown[]
  stack?: string
}

let logIdCounter = 0
const logs: LogEntry[] = []
const maxLogs = 1000
const listeners: Set<(logs: LogEntry[]) => void> = new Set()

let originalConsole: {
  log: typeof console.log
  info: typeof console.info
  warn: typeof console.warn
  error: typeof console.error
  debug: typeof console.debug
} | null = null

function formatMessage(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === 'object') {
        try {
          return JSON.stringify(arg, null, 2)
        } catch {
          return String(arg)
        }
      }
      return String(arg)
    })
    .join(' ')
}

function addLog(type: LogEntry['type'], args: unknown[]) {
  const entry: LogEntry = {
    id: ++logIdCounter,
    type,
    timestamp: Date.now(),
    message: formatMessage(args),
    args: [...args],
  }

  if (type === 'error') {
    try {
      throw new Error()
    } catch (e) {
      entry.stack = (e as Error).stack
    }
  }

  logs.push(entry)

  if (logs.length > maxLogs) {
    logs.shift()
  }

  listeners.forEach((listener) => listener([...logs]))
}

export function createDebugLogger() {
  if (originalConsole) {
    return
  }

  originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  }

  console.log = (...args: unknown[]) => {
    originalConsole!.log.apply(console, args)
    addLog('log', args)
  }

  console.info = (...args: unknown[]) => {
    originalConsole!.info.apply(console, args)
    addLog('info', args)
  }

  console.warn = (...args: unknown[]) => {
    originalConsole!.warn.apply(console, args)
    addLog('warn', args)
  }

  console.error = (...args: unknown[]) => {
    originalConsole!.error.apply(console, args)
    addLog('error', args)
  }

  console.debug = (...args: unknown[]) => {
    originalConsole!.debug.apply(console, args)
    addLog('debug', args)
  }
}

export function restoreConsole() {
  if (originalConsole) {
    console.log = originalConsole.log
    console.info = originalConsole.info
    console.warn = originalConsole.warn
    console.error = originalConsole.error
    console.debug = originalConsole.debug
    originalConsole = null
  }
}

export function getLogs(): LogEntry[] {
  return [...logs]
}

export function clearLogs() {
  logs.length = 0
  listeners.forEach((listener) => listener([]))
}

export function subscribeLogs(callback: (logs: LogEntry[]) => void): () => void {
  listeners.add(callback)
  callback([...logs])
  return () => {
    listeners.delete(callback)
  }
}

export function formatLogsForExport(logsToExport: LogEntry[]): string {
  return logsToExport
    .map((log) => {
      const time = new Date(log.timestamp).toLocaleString()
      return `[${time}] [${log.type.toUpperCase()}] ${log.message}`
    })
    .join('\n')
}

export function generateExportFileName(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  const hour = String(now.getHours()).padStart(2, '0')
  const minute = String(now.getMinutes()).padStart(2, '0')
  const second = String(now.getSeconds()).padStart(2, '0')
  return `logs_${year}${month}${day}_${hour}${minute}${second}.txt`
}
