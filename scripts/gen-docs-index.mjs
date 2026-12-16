/**
 * .docs 文档索引自动生成器（2026-12-16）
 *
 * 解决的问题：.docs/README.md 索引靠人工登记，AI 写文档不会记得更新，
 * 2026-11-20 ~ 12-15 期间漏登 107 篇。本脚本从目录全量重建索引表，
 * 让「登记」变成一条命令，不依赖任何人的记忆。
 *
 * 用法（仓库根）：
 *   node scripts/gen-docs-index.mjs          # 生成并写回 .docs/README.md
 *   node scripts/gen-docs-index.mjs --check  # 只校验，索引过时则退出码 1（供 CI/pre-commit 接入）
 *
 * 约定：
 * - 只替换 BEGIN/END 哨兵之间的表格，哨兵外的头部说明/脚注手工维护，不会被冲掉
 * - 目录排序：MM-DD 按数值升序 → 完整年份目录（2026-xx-xx）排在同月之后 → 根目录 . 文档置顶组
 * - 排除非文档目录（excels / importExcel 等无 .md 的子目录自然不出现在表中）
 * - 保持文件原有换行风格（CRLF/LF 自动探测）
 * - 零依赖，仅用 node:fs / node:path
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DOCS_DIR = path.join(ROOT, '.docs')
const INDEX_FILE = path.join(DOCS_DIR, 'README.md')
const BEGIN = '<!-- DOCS-INDEX:BEGIN -->'
const END = '<!-- DOCS-INDEX:END -->'
const CHECK_ONLY = process.argv.includes('--check')

if (!existsSync(DOCS_DIR)) {
  console.error(`[docs-index] 目录不存在: ${DOCS_DIR}`)
  process.exit(2)
}

/**
 * 排序分组（显式数字，不依赖 localeCompare 的隐式字符序）：
 * 0 = 全年日期目录 YYYY-MM-DD（历史最早批次，取月-日排同组之前）
 * 1 = MM-DD 目录（按数值月-日）
 * 2 = 其他未知目录
 * 3 = 根目录 . 文档（垫底）
 * 返回 { group, key }，组间按数字、组内按 key 字符串。
 */
function dirSortKey(dir) {
  const full = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dir)
  if (full) return { group: 0, key: `${full[2]}-${full[3]}` }
  const short = /^(\d{2})-(\d{2})$/.exec(dir)
  if (short) return { group: 1, key: `${short[1]}-${short[2]}` }
  return { group: dir === '.' ? 3 : 2, key: dir }
}

/** markdown 链接文本里的 ] 转义，避免破坏表格 */
function escapeLabel(name) {
  return name.replace(/\]/g, '\\]')
}

function collectEntries() {
  const entries = []
  for (const name of readdirSync(DOCS_DIR, { withFileTypes: true })) {
    if (name.isDirectory()) {
      if (name.name === 'excels' || name.name === 'importExcel') continue
      const dir = path.join(DOCS_DIR, name.name)
      for (const f of readdirSync(dir, { withFileTypes: true })) {
        if (f.isFile() && f.name.toLowerCase().endsWith('.md')) {
          entries.push({ dir: name.name, file: `${name.name}/${f.name}`, label: f.name.slice(0, -3), key: dirSortKey(name.name) })
        }
      }
    } else if (name.isFile() && name.name.toLowerCase().endsWith('.md') && name.name !== 'README.md') {
      entries.push({ dir: '.', file: name.name, label: name.name.slice(0, -3), key: dirSortKey('.') })
    }
  }
  // 排序：先按分组/键，同目录内按文件名
  entries.sort((a, b) =>
    a.key.group - b.key.group ||
    a.key.key.localeCompare(b.key.key, 'en') ||
    a.file.localeCompare(b.file, 'zh'))
  return entries
}

function buildTable(entries) {
  const head = [
    '| 目录 | 文档 |',
    '|------|------|',
  ]
  const rows = entries.map(e => `| \`${e.dir}\` | [${escapeLabel(e.label)}](${e.file}) |`)
  return [...head, ...rows].join('\n')
}

function generate() {
  const old = existsSync(INDEX_FILE) ? readFileSync(INDEX_FILE, 'utf8') : ''
  const newline = old.includes('\r\n') ? '\r\n' : '\n'
  const normalized = old.replace(/\r\n/g, '\n')
  const table = buildTable(collectEntries())

  let out
  if (normalized.includes(BEGIN) && normalized.includes(END)) {
    const before = normalized.slice(0, normalized.indexOf(BEGIN) + BEGIN.length)
    const after = normalized.slice(normalized.indexOf(END))
    out = `${before}\n${table}\n${after}`
  } else if (!old) {
    out = [
      '# .docs 文档索引',
      '',
      '> 由 `node scripts/gen-docs-index.mjs` 自动生成，请勿手工编辑表格。',
      '',
      BEGIN,
      table,
      END,
      '',
    ].join('\n')
  } else {
    console.error(`[docs-index] 未找到 ${BEGIN} / ${END} 哨兵，拒绝覆盖已有文件。请先在 .docs/README.md 加上这两个标记。`)
    process.exit(2)
  }

  return { out: out.replace(/\n/g, newline), old }
}

const { out, old } = generate()
if (CHECK_ONLY) {
  if (out === old) {
    console.log(`[docs-index] 索引已是最新（${(out.match(/^\| `/gm) || []).length} 条）`)
    process.exit(0)
  }
  console.error('[docs-index] 索引已过时：.docs/README.md 与目录实际内容不一致。')
  console.error('[docs-index] 请运行: node scripts/gen-docs-index.mjs')
  process.exit(1)
}
writeFileSync(INDEX_FILE, out, 'utf8')
console.log(`[docs-index] 已生成 .docs/README.md（${(out.match(/^\| `/gm) || []).length} 条文档）`)
