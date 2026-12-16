/**
 * 跨平台端口管理工具
 *
 * 解决原 main.ts 中强制 kill -9 占用端口进程的安全隐患：
 * 1. 生产环境默认不启用强制终止，避免误杀关键服务
 * 2. 通过 KILL_PORT_ON_CONFLICT 环境变量灵活控制
 * 3. 详细日志记录被终止进程信息（PID、命令、用户）
 * 4. 支持 Windows、Linux、macOS 三大平台
 */

import { execSync } from 'child_process'
import { info, warn, error } from '@/config/log4j'

/** 进程信息 */
interface ProcessInfo {
  pid: string
  command: string
  user?: string
}

/** 端口管理策略结果 */
type PortHandleResult = 'retry' | 'failed' | 'disabled'

export class PortManager {
  /**
   * 判断当前环境是否允许强制终止占用端口的进程
   * - production: 默认 false，需显式设置 KILL_PORT_ON_CONFLICT=true
   * - 其他环境:    默认 true，可通过 KILL_PORT_ON_CONFLICT=false 禁用
   */
  private static shouldKillOnConflict(): boolean {
    const flag = process.env.KILL_PORT_ON_CONFLICT
    if (process.env.NODE_ENV === 'production') {
      return flag === 'true'
    }
    return flag !== 'false'
  }

  /**
   * 获取占用指定端口的进程列表（跨平台）
   */
  private static getPortProcessInfo(port: number): ProcessInfo[] {
    try {
      if (process.platform === 'win32') {
        const output = execSync(`netstat -ano | findstr :${port}`, { encoding: 'utf-8' })
        return this.parseWindowsNetstat(output, port)
      }
      // Linux / macOS
      const output = execSync(`lsof -i tcp:${port} -P -n`, { encoding: 'utf-8' })
      return this.parseUnixLsof(output)
    } catch {
      // 命令不存在或无可占用进程时返回空数组
      return []
    }
  }

  /**
   * 解析 Windows netstat 输出
   * 示例: TCP    0.0.0.0:3000    0.0.0.0:0    LISTENING    1234
   * 2026-11-09 修复：端口前导符去掉 \s 要求——真实输出端口前是 IP 尾字符（0.0.0.0:3000），
   * 原正则 \s[:.]PORT\s 永不命中导致 Windows 探测恒空（测试 port-manager ③⑤ 实证）。
   * 边界安全性：IPv4 点分段最大 255，`.:PORT` 不会与 IP 段混淆；端口数字右侧强制 \s 锚定，
   * 查 300 不会误命中 :3000/:30033（数字后非空白不匹配）。
   * 2026-11-10 修复：只认 LISTENING 状态行——频繁重启时旧连接的 TIME_WAIT 残迹（PID=0）
   * 曾被误判为占用进程，taskkill /PID 0 必炸导致 nodemon 循环 crashed（当日 3 次实证）。
   */
  private static parseWindowsNetstat(output: string, port: number): ProcessInfo[] {
    const lines = output.split(/\r?\n/).filter(Boolean)
    const pids = new Set<string>()
    for (const line of lines) {
      if (!/LISTENING\s+\d+\s*$/.test(line)) continue
      const match = line.match(new RegExp(`[:.]${port}\\s.+?\\s(\\d+)\\s*$`))
      if (match) {
        pids.add(match[1])
      }
    }
    return Array.from(pids).map(pid => ({ pid, command: 'unknown' }))
  }

  /**
   * 解析 Unix lsof 输出
   * 示例: node  1234 user  22u  IPv4 0x...  TCP *:3000 (LISTEN)
   */
  private static parseUnixLsof(output: string): ProcessInfo[] {
    const lines = output.split(/\r?\n/).filter(Boolean)
    if (lines.length <= 1) return []
    const processes: ProcessInfo[] = []
    for (const line of lines.slice(1)) {
      const parts = line.trim().split(/\s+/)
      if (parts.length >= 3) {
        processes.push({
          command: parts[0],
          pid: parts[1],
          user: parts[2]
        })
      }
    }
    return processes
  }

  /**
   * 终止占用端口的所有进程
   */
  private static killPortProcesses(port: number): boolean {
    const processes = this.getPortProcessInfo(port)
    if (processes.length === 0) {
      info(`端口 ${port} 未发现占用进程`)
      return true
    }

    warn(`发现 ${processes.length} 个进程占用端口 ${port}:`)
    processes.forEach(proc => {
      warn(`  PID: ${proc.pid}, 命令: ${proc.command}${proc.user ? `, 用户: ${proc.user}` : ''}`)
    })

    let allSuccess = true
    for (const proc of processes) {
      try {
        if (process.platform === 'win32') {
          execSync(`taskkill /F /PID ${proc.pid}`, { stdio: 'ignore' })
        } else {
          execSync(`kill -9 ${proc.pid}`, { stdio: 'ignore' })
        }
        info(`已终止进程: PID ${proc.pid} (${proc.command})`)
      } catch (err) {
        error(`终止进程失败: PID ${proc.pid}`, err)
        allSuccess = false
      }
    }
    return allSuccess
  }

  /**
   * 处理端口冲突
   * @returns 'retry' 表示已释放端口可重试; 'failed' 表示终止失败; 'disabled' 表示策略禁止终止
   */
  public static async handlePortConflict(port: number): Promise<PortHandleResult> {
    if (!this.shouldKillOnConflict()) {
      error(`端口 ${port} 被占用，当前环境（NODE_ENV=${process.env.NODE_ENV ?? 'undefined'}）配置为不自动释放端口`)
      error('如需启用自动端口清理，请设置环境变量 KILL_PORT_ON_CONFLICT=true 后重试')
      return 'disabled'
    }

    warn(`端口 ${port} 被占用，尝试自动释放...`)
    const success = this.killPortProcesses(port)

    if (success) {
      info('端口释放成功，1 秒后重试启动...')
      await new Promise(resolve => setTimeout(resolve, 1000))
      return 'retry'
    }

    error('端口释放失败，请手动检查后重试')
    return 'failed'
  }
}

export default PortManager
