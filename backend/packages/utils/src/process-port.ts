import net from 'net'
import { execSync } from 'child_process'
import os from 'os'

/**
 * 检测指定端口是否可用（未被占用）
 *
 * 通过创建一个临时的 TCP Server 并尝试监听目标端口来判断端口状态：
 * - 如果 `listening` 事件触发 → 端口可用，立即关闭临时 Server
 * - 如果 `error` 事件触发 → 端口已被占用
 *
 * @param port - 要检测的端口号（1-65535）
 * @returns Promise<boolean> 端口可用返回 `true`，已被占用返回 `false`
 *
 * @example
 * ```ts
 * const available = await isPortAvailable(3000)
 * if (available) {
 *   server.listen(3000)
 * }
 * ```
 */
export function isPortAvailable(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.once('error', () => resolve(false))
    server.once('listening', () => {
      server.close()
      resolve(true)
    })
    server.listen(port)
  })
}

/**
 * 获取占用指定端口的进程 PID
 *
 * - Windows: `netstat -ano | findstr :{port} | findstr LISTENING`
 * - Linux/macOS: `lsof -i :{port} -t` 或 `ss -tlnp`
 *
 * @param port - 目标端口号
 * @returns 占用该端口的进程 PID，若端口未被占用或命令执行失败则返回 `null`
 */
export function getPortPid(port: number): number | null {
  const platform = os.platform()
  try {
    let output: string
    if (platform === 'win32') {
      output = execSync(`netstat -ano | findstr :${port} | findstr LISTENING`, { encoding: 'utf8' })
    } else {
      // Linux/macOS
      try {
        // 优先使用 lsof
        output = execSync(`lsof -i :${port} -t 2>/dev/null`, { encoding: 'utf8' })
      } catch {
        // 回退到 ss
        try {
          output = execSync(`ss -tlnp 'sport = :${port}' 2>/dev/null`, { encoding: 'utf8' })
        } catch {
          // 最后回退到 netstat（部分系统安装了）
          output = execSync(`netstat -tlnp 2>/dev/null | grep :${port}`, { encoding: 'utf8' })
        }
      }
    }

    const lines = output.trim().split('\n').filter(Boolean)
    for (const line of lines) {
      // 尝试从不同输出格式中提取 PID
      // lsof 输出就是 PID 数字
      if (platform !== 'win32') {
        const pid = parseInt(line.trim().split(/\s+/)[0], 10)
        if (!isNaN(pid)) return pid
      } else {
        // Windows netstat: TCP    0.0.0.0:30888    0.0.0.0:0    LISTENING    12345
        const parts = line.trim().split(/\s+/)
        if (parts.length >= 5) {
          const pid = parseInt(parts[4], 10)
          if (!isNaN(pid)) return pid
        }
      }
    }
  } catch {
    // ignore
  }
  return null
}

/**
 * 强制终止指定 PID 的进程
 *
 * - Windows: `taskkill /F /PID {pid}`
 * - Linux/macOS: `kill -9 {pid}`
 *
 * @param pid - 目标进程的 PID（Process ID）
 * @returns 进程成功终止返回 `true`，进程不存在或无权限终止则返回 `false`
 */
export function killProcess(pid: number): boolean {
  try {
    const platform = os.platform()
    if (platform === 'win32') {
      execSync(`taskkill /F /PID ${pid}`)
    } else {
      execSync(`kill -9 ${pid}`)
    }
    return true
  } catch {
    return false
  }
}

/**
 * 等待指定端口释放（轮询检测）
 *
 * 以固定间隔（500ms）轮询检测端口是否变为可用状态，
 * 直到超时或端口释放。适用于进程被终止后需要等待 OS 回收端口的场景。
 *
 * @param port - 等待释放的目标端口号
 * @param maxWaitMs - 最大等待时间（毫秒），默认 5000ms（5秒）
 * @returns Promise<boolean> 在超时前端口释放返回 `true`，超时仍未释放返回 `false`
 */
export async function waitForPortRelease(port: number, maxWaitMs = 5000): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < maxWaitMs) {
    if (await isPortAvailable(port)) return true
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  return false
}
