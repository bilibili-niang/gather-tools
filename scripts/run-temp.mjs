/**
 * .temp 临时脚本统一运行器（2026-10-14 工程化优化 B1）
 *
 * 解决的问题：.temp 脚本引用 backend app 服务层时，tsx（esbuild）缺
 * emitDecoratorMetadata，import ORM 模型链必炸；且脚本必须复制到 app 根目录
 * 用 ts-node + 正确编译参数执行（跨目录引入会分裂模型注册宇宙）。
 * 这套配方的完整背景见 .docs/10-14/工程化优化需求与实施方案.md §B1 与
 * .temp/tg-listener/pilot-history-backfill.ts 头注释。
 *
 * 用法（仓库根）：
 *   node scripts/run-temp.mjs <脚本相对.temp路径> [传给脚本的参数...]
 *   例：node scripts/run-temp.mjs review-unchecked/1-check.mts
 *
 * 约定：
 * - 脚本头注释用 `@app: <workspace相对app目录>` 声明目标 app（缺省 backend/apps/crossPlatformBackend）
 * - 脚本自身负责 module-alias/addModels 等模型绑定（脚本语义，不由运行器隐藏）
 * - 脚本内文件读写一律用绝对路径或 process.cwd()（app 根），不要用相对 .temp 的路径
 * - ⚠️ 脚本禁止顶层 await（含 `await import`）：ts-node 对含 TLA 的脚本走 Node 原生
 *   ESM 通道，无法解析 `@/` 别名与无扩展名导入——逻辑包进 `async function main()` 执行
 * - 退出码透传脚本退出码；临时副本（.tmp-run.ts）无论成功失败都会清理
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_APP = 'backend/apps/crossPlatformBackend'
const TS_NODE_ARGS = [
  '--transpile-only',
  '--compiler-options',
  JSON.stringify({ module: 'commonjs', moduleResolution: 'node', esModuleInterop: true }),
]

const [, , scriptArg, ...scriptArgs] = process.argv
if (!scriptArg) {
  console.error('用法: node scripts/run-temp.mjs <脚本相对.temp路径> [脚本参数...]')
  process.exit(2)
}

const scriptPath = path.join(ROOT, '.temp', scriptArg)
if (!existsSync(scriptPath)) {
  console.error(`脚本不存在: ${scriptPath}`)
  process.exit(2)
}
if (!/\.(mts|ts)$/.test(scriptPath)) {
  console.error('仅支持 .ts/.mts 脚本')
  process.exit(2)
}

// 目标 app 根：脚本头注释 `@app:` 声明优先，缺省 crossPlatformBackend
const head = readFileSync(scriptPath, 'utf-8').slice(0, 4000)
const appMatch = /@app:\s*(\S+)/.exec(head)
const appDir = path.join(ROOT, appMatch ? appMatch[1] : DEFAULT_APP)
if (!existsSync(path.join(appDir, 'package.json'))) {
  console.error(`app 目录不存在: ${appDir}（可在脚本头注释写 "@app: <workspace相对app目录>" 声明）`)
  process.exit(2)
}

// ts-node 必须从 app 根解析（借其 tsconfig 与 node_modules）
const requireFromApp = createRequire(path.join(appDir, 'package.json'))
let tsNodeBin
try {
  tsNodeBin = requireFromApp.resolve('ts-node/dist/bin')
} catch {
  console.error(`app 未安装 ts-node: ${appDir}`)
  process.exit(2)
}

const tmpCopy = path.join(appDir, '.tmp-run.ts')
copyFileSync(scriptPath, tmpCopy)
try {
  const res = spawnSync(process.execPath, [tsNodeBin, ...TS_NODE_ARGS, tmpCopy, ...scriptArgs], {
    cwd: appDir,
    stdio: 'inherit',
  })
  if (res.error) console.error('[run-temp] spawn 失败:', res.error.message)
  process.exit(res.status ?? 1)
} finally {
  try { rmSync(tmpCopy) } catch { /* 尽力清理 */ }
}
