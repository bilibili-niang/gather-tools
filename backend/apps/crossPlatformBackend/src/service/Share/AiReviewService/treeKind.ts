/**
 * 文件树内容形态判别（0926 误配治理）
 *
 * 背景：LLM 识别只看单元命名，跨媒介 IP（文明/最后生还者等）的游戏资源常被错配成
 * 同名纪录片/电影（实测：文明六 → TMDB《四大文明》220867 + 《西方文明的衰落3》44848）。
 * 文件树形态是最廉价可靠的内容形态信号：
 *   - 游戏树：exe/msi 安装器、修改器/升级档/存档/DLC 目录、免安装/破解组标记，无大体积视频
 *   - 影视树：大体积视频文件或季集命名视频
 * 纯逻辑无 IO，供识别 prompt 标注与 works 富化的 kind 硬约束共用；单测覆盖。
 */
import type { FileTreeNode } from '@/schema/share/Share'

export type TreeContentKind = 'game' | 'video' | 'unknown'

/** 视频扩展名（.iso 游戏影视两用，不参与判定） */
const VIDEO_EXTS = new Set([
  'mkv', 'mp4', 'avi', 'ts', 'm2ts', 'wmv', 'mov', 'flv', 'rmvb', 'mpg', 'mpeg', 'vob', 'webm'
])

/** 视频文件的体积门槛：低于此值的零散视频（游戏预告片等）不构成影视证据 */
const VIDEO_FILE_MIN_BYTES = 300 * 1024 * 1024

/** 季集命名（任意体积即可计为影视证据） */
const EPISODE_NAME_RE = /s\d{1,2}e\d{1,3}|第\s*\d+\s*[集话]|season\s*\d+|season\d+/i

/** 游戏特征标记（文件/目录名；中文网盘游戏包实测词汇 + 常见破解组/运行库安装器） */
const GAME_NAME_RE =
  /修改器|升级档|升级补丁|免安装|安装包|安装教程|汉化补丁|硬盘版|解压即玩|校验文件完整性|存档|dlc\b|setup|installer|repack|crack|codex|cpy\b|skidrow|goldberg|empress|fitgirl|dodi|steam_api|steamsettings|gog\b|redist|_commonredist|vcredist|directx/i

/**
 * 判别文件树内容形态：
 *   仅命中游戏特征（含 exe/msi）→ game；仅有达体积门槛/季集命名的视频 → video；
 *   两者并存或均无 → unknown（不约束，维持全来源识别）。
 */
export function detectTreeContentKind(tree: FileTreeNode | null | undefined): TreeContentKind {
  if (!tree) return 'unknown'
  let gameHits = 0
  let videoHits = 0
  const walk = (node: FileTreeNode | null | undefined): void => {
    if (!node) return
    const name = String(node.name || '')
    if (node.type === 'dir') {
      if (GAME_NAME_RE.test(name)) gameHits++
      ;(node.children || []).forEach(walk)
      return
    }
    const dot = name.lastIndexOf('.')
    const ext = dot >= 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : ''
    const size = typeof node.size === 'number' ? node.size : 0
    if (ext === 'exe' || ext === 'msi') gameHits++
    if (GAME_NAME_RE.test(name)) gameHits++
    if (VIDEO_EXTS.has(ext) && (size >= VIDEO_FILE_MIN_BYTES || EPISODE_NAME_RE.test(name))) videoHits++
  }
  walk(tree)
  if (gameHits > 0 && videoHits === 0) return 'game'
  if (videoHits > 0 && gameHits === 0) return 'video'
  return 'unknown'
}

/**
 * 树形态对 works 单元 kind 的硬约束（富化路由前调用）：
 *   游戏树的 movie/tv 单元一律改走游戏路由（LLM 跨媒介误判兜底，RAWG 相似度守卫+未命中
 *   落 notFound，宁缺勿假）；影视树的 game 单元改走影视路由（TMDB 多类型搜索自定 movie/tv）；
 *   unknown 不约束。
 */
export function resolveWorkKindByTree(rawKind: string, treeKind: TreeContentKind): string {
  if (treeKind === 'game' && (rawKind === 'movie' || rawKind === 'tv')) return 'game'
  if (treeKind === 'video' && rawKind === 'game') return 'movie'
  return rawKind
}
