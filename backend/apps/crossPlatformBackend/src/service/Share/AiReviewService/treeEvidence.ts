/**
 * LLM 输入层：全树候选名频次摘要（E1，2026-12-04）
 *
 * 背景：`sampleTree` 只给 LLM 200 行采样文本，短剧文件树动辄上百集，
 * 完整剧名与防爬残缺串（`D斗🍍`）的频次对比被截断淹没。本模块基于全树
 * （复用 collectTreeNames 的 2000 条上限）产出结构性证据，让 LLM 交叉验证标题。
 *
 * 设计边界：
 *   - 只做统计，不改写标题——残缺串原样呈现，与分享标题形成对比由 LLM 判断
 *   - 去噪用 stripNoise + deinterfereTitle：剥画质/扩展名与汉字间插入字母，
 *     但保留开头孤立字母（D斗🍍）——它与 A计划 形式相同，须由 LLM 结合分享标题区分
 *   - 纯函数、零 IO，可直接单测
 */
import { collectTreeNames } from '@/service/Share/CodeReview/legal'
import { analyzeTree, deinterfereTitle, humanSize, stripNoise } from '@/service/Share/CodeReview/works'
import { detectTreeShapeSignals, formatTreeShapeSignals } from './treeShape'
import type { FileTreeNode } from '@/schema/share/Share'

const NAME_LIMIT = 2000
const TOP_N = 10

interface NameBucket {
  count: number
  dirs: number
  files: number
}

/**
 * 全树节点名频次摘要（注入 LLM user prompt 的 treeEvidenceText 字段）
 * @param root 文件树根
 * @param shareTitle 分享标题（仅用于标注参照，不改变输出频次）
 * @returns 摘要文本；无树时返回空串（调用方跳过注入）
 */
export function buildTreeEvidenceText(root: FileTreeNode | null, shareTitle = ''): string {
  // 无子节点时统计无意义（根节点自身不算证据），避免 prompt 注入噪声
  if (!root || !Array.isArray((root as any).children) || (root as any).children.length === 0) return ''

  const nodes = collectTreeNames(root as any, NAME_LIMIT)
  if (nodes.length <= 1) return ''

  // 1. 节点名频次（去噪后归并；目录/文件分别计数）
  const buckets = new Map<string, NameBucket>()
  for (const n of nodes) {
    const cleaned = deinterfereTitle(stripNoise(n.name)) || stripNoise(n.name)
    if (cleaned.length < 2) continue
    // 纯数字/纯集号无区分价值
    if (/^[\d\s]+$/.test(cleaned)) continue
    let b = buckets.get(cleaned)
    if (!b) {
      b = { count: 0, dirs: 0, files: 0 }
      buckets.set(cleaned, b)
    }
    b.count++
    if (n.type === 'dir') b.dirs++
    else b.files++
  }

  const top = [...buckets.entries()]
    .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
    .slice(0, TOP_N)

  // 2. 集数统计：从文件名提取集号，找最长连续段
  const episodes = new Set<number>()
  for (const n of nodes) {
    const name = String(n.name ?? '')
    const m = name.match(/(?:第\s*)?(\d{1,4})\s*集/i) || name.match(/(?:^|[\s._-])[Ee][Pp]?\s*(\d{1,4})(?:$|[\s._-])/i)
    if (m) {
      const num = Number(m[1])
      if (num > 0 && num < 10000) episodes.add(num)
    }
  }
  const sorted = [...episodes].sort((a, b) => a - b)
  let bestStart = 0
  let bestLen = 0
  let curStart = 0
  let curLen = 0
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] === sorted[i - 1] + 1) {
      curLen++
    } else {
      curStart = i
      curLen = 1
    }
    if (curLen > bestLen) {
      bestLen = curLen
      bestStart = curStart
    }
  }
  const episodeText =
    bestLen >= 2
      ? `集数统计：连续编号视频 ${bestLen} 个（第${String(sorted[bestStart]).padStart(3, '0')}-${String(sorted[bestStart + bestLen - 1]).padStart(3, '0')}集）`
      : sorted.length > 0
        ? `集数统计：检出 ${sorted.length} 个离散集号，无连续段`
        : '集数统计：未检出集号'

  // 3. 形态统计（复用 analyzeTree）；总大小单独遍历
  const stats = analyzeTree(root as any)
  let totalBytes = 0
  let sizeKnown = true
  const walkSize = (node: FileTreeNode) => {
    if (node.type === 'dir') {
      for (const c of node.children ?? []) walkSize(c)
      return
    }
    if (typeof node.size === 'number') totalBytes += node.size
    else sizeKnown = false
  }
  walkSize(root)
  const sizeText = sizeKnown && totalBytes > 0 ? `，总大小 ${humanSize(totalBytes)}` : ''
  const shapeText = `形态：视频 ${stats.video} / 其他 ${Math.max(0, stats.fileCount - stats.video)} / 目录 ${stats.dirCount}${sizeText}`

  // 4. 拼装（参照标题只在提示里出现一次，避免 prompt 膨胀）
  const lines: string[] = []
  lines.push(`全树节点名频次 Top${TOP_N}（去噪后，基于全树统计，不受上方采样截断影响）：`)
  for (const [name, b] of top) {
    lines.push(`  ${name}  ${b.count} 次（目录 ${b.dirs} / 文件 ${b.files}）`)
  }
  if (buckets.size > TOP_N) lines.push(`  ...（其余 ${buckets.size - TOP_N} 种名称未列出）`)
  lines.push(episodeText)
  lines.push(shapeText)
  lines.push(formatTreeShapeSignals(detectTreeShapeSignals(root)))
  if (shareTitle) lines.push(`参照分享标题：${shareTitle}（若高频节点名是其残缺投影，以完整形态为准）`)
  return lines.join('\n')
}
