// 生成 1GB 标准日志夹具（OpenIt性能基准与测量.md §3）
// 规格：90% 常规行 256~768B（嵌 JSON 片段）+ 10% 超长行 10K~64KB；确定性种子可复现
// 跑法：node bench/gen-1g-log.ts   （产物 bench/fixtures/bench-1g.log，已 gitignore）
import { writeSync, openSync, closeSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

const TARGET = 1024 * 1024 * 1024 // 1 GiB
const outDir = join(import.meta.dirname ?? '.', 'fixtures')
const outPath = join(outDir, 'bench-1g.log')
mkdirSync(outDir, { recursive: true })

// mulberry32 确定性 PRNG
let seed = 0x1a2b3c4d
function rand(): number {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const FILLER = 'abcdefghijklmnopqrstuvwxyz0123456789'
const LEVELS = ['info', 'warn', 'error', 'debug']

function fillerTo(n: number): string {
  let s = ''
  while (s.length < n) s += FILLER
  return s.slice(0, n)
}

function makeLine(): string {
  const level = LEVELS[Math.floor(rand() * LEVELS.length)] ?? 'info'
  const ts = 1700000000000 + Math.floor(rand() * 100000000)
  if (rand() < 0.1) {
    // 超长行：10K~64KB，嵌大 JSON
    const len = 10_240 + Math.floor(rand() * (65_536 - 10_240))
    const payload = fillerTo(len - 200)
    return `2026-10-23T12:00:00Z [${level}] long-line event={"kind":"bulk","payload":"${payload}"}\n`
  }
  const pad = 256 + Math.floor(rand() * 512)
  const msg = fillerTo(Math.max(8, pad - 160))
  return `2026-10-23T12:00:00Z [${level}] request id=${Math.floor(rand() * 1e9)} json={"user":"u${Math.floor(rand() * 1e6)}","action":"query","target":"${msg.slice(0, 24)}","ts":${ts}} pad=${msg}\n`
}

const CHUNK = 4 * 1024 * 1024
let buf = ''
let written = 0
let lines = 0
const fd = openSync(outPath, 'w')
const t0 = Date.now()

function flush(force = false) {
  if (buf.length >= CHUNK || (force && buf.length > 0)) {
    writeSync(fd, buf)
    written += Buffer.byteLength(buf)
    buf = ''
  }
}

while (written < TARGET) {
  buf += makeLine()
  lines++
  flush()
}
flush(true)
closeSync(fd)

const mb = (written / 1024 ** 2).toFixed(1)
console.log(`完成：${outPath}`)
console.log(`大小 ${mb} MB · ${lines.toLocaleString()} 行 · 耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)
