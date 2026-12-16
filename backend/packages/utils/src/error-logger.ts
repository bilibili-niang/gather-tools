import fs from 'fs'
import path from 'path'

/**
 * 错误日志配置选项
 */
export interface ErrorLoggerOptions {
  /** 日志目录路径，默认为项目根目录下的 .log 文件夹 */
  logDir?: string
  /** 日志文件名前缀，默认为 error */
  filenamePrefix?: string
  /** 是否同时输出到控制台，默认为 true */
  consoleOutput?: boolean
}

/**
 * 获取项目根目录
 * 从当前工作目录向上查找，直到找到包含 package.json 的目录
 *
 * @returns 项目根目录路径
 */
function getProjectRoot(): string {
  let currentDir = process.cwd()

  while (currentDir !== path.parse(currentDir).root) {
    if (fs.existsSync(path.join(currentDir, 'package.json'))) {
      return currentDir
    }
    currentDir = path.dirname(currentDir)
  }

  return process.cwd()
}

/**
 * 确保目录存在，不存在则创建
 *
 * @param dirPath - 目录路径
 */
function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

/**
 * 格式化错误信息
 *
 * @param error - 错误对象或错误信息
 * @returns 格式化后的错误字符串
 */
function formatError(error: unknown): string {
  const timestamp = new Date().toISOString()
  let errorMessage: string
  let errorStack: string | undefined

  if (error instanceof Error) {
    errorMessage = error.message
    errorStack = error.stack
  } else if (typeof error === 'string') {
    errorMessage = error
  } else {
    errorMessage = String(error)
  }

  let logContent = `[${timestamp}] ERROR: ${errorMessage}\n`

  if (errorStack) {
    logContent += `Stack Trace:\n${errorStack}\n`
  }

  logContent += `Process Info:\n`
  logContent += `  PID: ${process.pid}\n`
  logContent += `  Platform: ${process.platform}\n`
  logContent += `  Node Version: ${process.version}\n`
  logContent += `  Working Directory: ${process.cwd()}\n`
  logContent += `${'='.repeat(80)}\n`

  return logContent
}

/**
 * 获取日志文件路径
 *
 * @param logDir - 日志目录
 * @param filenamePrefix - 文件名前缀
 * @returns 完整的日志文件路径
 */
function getLogFilePath(logDir: string, filenamePrefix: string): string {
  const date = new Date()
  const dateStr = date.toISOString().split('T')[0]
  return path.join(logDir, `${filenamePrefix}-${dateStr}.log`)
}

/**
 * 写入错误日志到文件
 *
 * @param error - 错误对象或错误信息
 * @param options - 日志配置选项
 * @returns 日志文件路径
 */
export function writeErrorLog(error: unknown, options: ErrorLoggerOptions = {}): string {
  const {
    logDir = path.join(getProjectRoot(), '.log'),
    filenamePrefix = 'error',
    consoleOutput = true
  } = options

  ensureDir(logDir)

  const logContent = formatError(error)
  const logFilePath = getLogFilePath(logDir, filenamePrefix)

  fs.writeFileSync(logFilePath, logContent, 'utf8')

  if (consoleOutput) {
    console.error(logContent)
  }

  return logFilePath
}

/**
 * 设置全局未捕获异常处理器
 * 捕获 process.on('uncaughtException') 和 process.on('unhandledRejection')
 *
 * @param options - 日志配置选项
 * @returns 取消监听的函数
 *
 * @example
 * ```ts
 * // 在应用启动时调用
 * setupGlobalErrorHandler({
 *   logDir: path.join(__dirname, '../.log'),
 *   filenamePrefix: 'app-error'
 * })
 * ```
 */
export function setupGlobalErrorHandler(options: ErrorLoggerOptions = {}): () => void {
  const uncaughtExceptionHandler = (error: Error) => {
    writeErrorLog(error, { ...options, consoleOutput: true })
    process.exit(1)
  }

  const unhandledRejectionHandler = (reason: unknown) => {
    writeErrorLog(reason instanceof Error ? reason : new Error(String(reason)), options)
  }

  process.on('uncaughtException', uncaughtExceptionHandler)
  process.on('unhandledRejection', unhandledRejectionHandler)

  return () => {
    process.off('uncaughtException', uncaughtExceptionHandler)
    process.off('unhandledRejection', unhandledRejectionHandler)
  }
}

/**
 * 包装异步函数，自动捕获并记录错误
 *
 * @param fn - 要包装的异步函数
 * @param options - 日志配置选项
 * @returns 包装后的函数
 *
 * @example
 * ```ts
 * const safeInitDatabase = withErrorLogging(initDatabase, {
 *   filenamePrefix: 'db-error'
 * })
 *
 * // 使用
 * await safeInitDatabase()
 * ```
 */
export function withErrorLogging<T extends (...args: unknown[]) => Promise<unknown>>(
  fn: T,
  options: ErrorLoggerOptions = {}
): (...args: Parameters<T>) => Promise<ReturnType<T> | undefined> {
  return async (...args: Parameters<T>): Promise<ReturnType<T> | undefined> => {
    try {
      return (await fn(...args)) as ReturnType<T>
    } catch (error) {
      writeErrorLog(error, options)
      return undefined
    }
  }
}
