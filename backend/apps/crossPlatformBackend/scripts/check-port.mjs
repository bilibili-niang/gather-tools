/**
 * dev 启动端口预检（2026-10-14 工程化优化 B2）
 *
 * 防坑：端口上挂着旧的 ts-node/tsx 进程（无热重载）时，nodemon 照样退出——
 * 开发者以为服务是最新代码，实际跑的是旧进程（实测案例：10-11 启动的旧进程
 * 导致新路由 404，见 .docs/10-14/工程化优化需求与实施方案.md §B2）。
 * 本预检在 dev 链路最前执行：端口被占即报错退出并列出占用 PID。
 *
 * 用法：node scripts/check-port.mjs [端口]（缺省读 .env.development 的 PORT，再缺省 30033）
 * 挂接：package.json dev 脚本首段（见 adminBackend:dev）
 */
import { createServer } from 'node:net'
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const argPort = Number(process.argv[2])
let port = argPort
if (!Number.isInteger(port) || port <= 0) {
  // dev 链路固定用 .env.development（与 adminBackend:dev 的 dotenv -e 一致）
  const envPath = new URL('../.env.development', import.meta.url)
  if (existsSync(envPath)) {
    const m = /^PORT=(\d+)/m.exec(readFileSync(envPath, 'utf-8'))
    if (m) port = Number(m[1])
  }
}
if (!Number.isInteger(port) || port <= 0) port = 30033

const occupied = await new Promise((resolve) => {
  const probe = createServer()
  probe.once('error', () => resolve(true))
  probe.once('listening', () => probe.close(() => resolve(false)))
  probe.listen(port, '0.0.0.0')
})

if (!occupied) {
  console.log(`[check-port] 端口 ${port} 空闲，启动继续`)
  process.exit(0)
}

let pidHint = ''
try {
  const out = execSync(`netstat -ano | findstr ":${port} " | findstr LISTENING`, { encoding: 'utf-8' })
  const pids = [...new Set(out.split(/\r?\n/).map(l => l.trim().split(/\s+/).pop()).filter(Boolean))]
  pidHint = pids.length ? `（占用 PID: ${pids.join(', ')}，可 taskkill /PID <pid> /F /T 结束）` : ''
} catch { /* findstr 无匹配等情况，忽略 */ }

console.error(`[check-port] 端口 ${port} 已被占用，拒绝启动 dev 服务，防止误连旧代码进程${pidHint}`)
console.error('[check-port] 若确认是残留进程，请结束它后重试；若是其他服务占用，请改 .env.development 的 PORT')
process.exit(1)
