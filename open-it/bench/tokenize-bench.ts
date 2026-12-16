// M2 验收基准（虚拟文本视图设计 §7）：vscode-textmate 顺序 tokenize + ruleStack 检查点，
// 验收 = 跳第 10 万行、从检查点续跑并着色 60 行 < 100ms。
// 跑法：cd open-it && node bench/tokenize-bench.ts
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import vtm from 'vscode-textmate'
import onig from 'vscode-oniguruma'
import tsGrammar from '@shikijs/langs/typescript'
import darkPlus from '@shikijs/themes/dark-plus'

// UMD 包在 node ESM 下命名导出探测失败，default 解构；导出名是 loadWASM（大写）
const { INITIAL, Registry } = vtm as typeof import('vscode-textmate')
type StateStack = import('vscode-textmate').StateStack
const onigInner = (onig as unknown as { default?: typeof onig }).default ?? onig
const { loadWASM } = onigInner as unknown as {
  loadWASM: (data: ArrayBuffer) => void | Promise<void>
}
await loadWASM(readFileSync(join(import.meta.dirname ?? '.', '../node_modules/vscode-oniguruma/release/onig.wasm')))

const CHECKPOINT_EVERY = 500
const CHECKPOINT_LRU = 40

const rawGrammarInput = tsGrammar as unknown as object | object[]
// shiki v3 的 langs 导出是 [grammar] 数组形态，取 [0]
const rawGrammar = (Array.isArray(rawGrammarInput) ? rawGrammarInput[0] : rawGrammarInput) as never

const registry = new Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (s: string[]) => onig.createOnigScanner(s),
    createOnigString: (s: string) => onig.createOnigString(s),
  }),
  loadGrammar: async () => rawGrammar,
})
const grammar = (await registry.loadGrammar('source.ts'))!

// —— 合成 12 万行 TS 风格内容（内存中，不落盘） ——
const LINES = 120_000
const lines: string[] = []
for (let i = 0; i < LINES; i++) {
  switch (i % 5) {
    case 0:
      lines.push(`export function handler${i}(req: Request): Response {`)
      break
    case 1:
      lines.push(`  const payload = { id: ${i}, tags: ["a", "b"], ok: true };`)
      break
    case 2:
      lines.push(`  // TODO: 注释第 ${i} 行 —— 中日英 mixed comment`)
      break
    case 3:
      lines.push(`  if (payload.ok) return json(payload, 200);`)
      break
    default:
      lines.push(`}`)
  }
}

// —— 主题匹配（与 worker 同款的切片版：末段对齐打分） ——
const rules: { sel: string[][]; color: string }[] = []
for (const entry of (darkPlus as { tokenColors?: { scope?: string | string[]; settings?: { foreground?: string } }[] })
  .tokenColors ?? []) {
  const scopes = typeof entry.scope === 'string' ? [entry.scope] : (entry.scope ?? [])
  for (const scope of scopes) {
    for (const s of scope.split(',')) {
      rules.push({ sel: s.trim().split(/\s+/), color: entry.settings?.foreground ?? '' })
    }
  }
}
function colorOf(scopes: string[]): string {
  const last = scopes[scopes.length - 1] ?? ''
  let best = { score: 0, color: '' }
  for (const r of rules) {
    const tail = r.sel[r.sel.length - 1]
    if (!tail) continue
    if (last === tail || last.startsWith(`${tail}.`)) {
      const score = r.sel.length * 10
      if (score > best.score) best = { score, color: r.color }
    }
  }
  return best.color
}

// —— 顺序 tokenize + 检查点 ——
const checkpoints = new Map<number, StateStack>()
let stack: StateStack = INITIAL
const t0 = performance.now()
for (let i = 0; i < LINES; i++) {
  const r = grammar.tokenizeLine(lines[i] ?? '', stack)
  stack = r.ruleStack
  if ((i + 1) % CHECKPOINT_EVERY === 0) {
    checkpoints.set(i + 1, stack.clone())
    if (checkpoints.size > CHECKPOINT_LRU) {
      const oldest = checkpoints.keys().next().value
      if (oldest !== undefined) checkpoints.delete(oldest)
    }
  }
}
const seqMs = performance.now() - t0
console.log(`[bench] 顺序 tokenize ${LINES} 行: ${seqMs.toFixed(0)} ms（${(LINES / seqMs).toFixed(0)} 行/ms）`)
console.log(`[bench] 检查点数: ${checkpoints.size}（LRU ${CHECKPOINT_LRU}）`)

// —— 跳第 100000 行：检查点恢复 + 最多 499 行续跑 + 60 行着色 ——
const JUMP = 100_000
const bucket = Math.floor(JUMP / CHECKPOINT_EVERY) * CHECKPOINT_EVERY
const t1 = performance.now()
let jumpStack = checkpoints.get(bucket) ?? INITIAL
const rerun = JUMP - bucket
for (let l = 0; l < rerun; l++) {
  jumpStack = grammar.tokenizeLine('', jumpStack).ruleStack
}
let spans = 0
let colored = 0
for (let l = JUMP; l < JUMP + 60; l++) {
  const r = grammar.tokenizeLine(lines[l] ?? '', jumpStack)
  jumpStack = r.ruleStack
  for (const t of r.tokens) {
    if (t.endIndex > t.startIndex) {
      spans++
      if (colorOf(t.scopes) !== '') colored++
    }
  }
}
const jumpMs = performance.now() - t1
console.log(`[bench] 跳第 ${JUMP} 行（检查点续跑 ${rerun} 行 + 60 行着色）: ${jumpMs.toFixed(1)} ms`)
console.log(`[bench] 着色 token ${spans} 个，其中命中主题色 ${colored} 个`)
console.log(jumpMs < 100 ? '✅ 验收通过（< 100ms）' : '❌ 验收不达标（≥ 100ms）')
