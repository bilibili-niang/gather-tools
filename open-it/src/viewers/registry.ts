/**
 * viewer 路由注册表（设计文档 §3：每类型一个懒加载 renderer）
 *
 * 两级判定：
 * 1. 静态：扩展名 → 预期 viewer（v1 只有 text / markdown 有真实现）
 * 2. 运行时：Rust 会话探测 isBinary → text 转 binary（hex 兜底，铁律 3 永不弹「无法打开」）
 */

export type ViewerKind =
  'text' | 'markdown' | 'csv' | 'sheet' | 'word' | 'xmind' | 'pdf' | 'image' | 'media' | 'model' | 'binary'

const MARKDOWN_EXTS = new Set(['md', 'markdown', 'mdx'])

const CSV_EXTS = new Set(['csv', 'tsv'])

// 电子表格容器：SheetJS 前端解析渲染（xlsx/xls → viewers/sheet/）
const SHEET_EXTS = new Set(['xlsx', 'xls'])

// 容器格式：前端解析渲染（docx-preview / xmind content.json）
const WORD_EXTS = new Set(['docx'])
const PDF_EXTS = new Set(['pdf'])
const XMIND_EXTS = new Set(['xmind'])

// 三维模型：Web 标准与轻量格式走 three.js 真实现（viewers/model/）
const MODEL_EXTS = new Set(['glb', 'gltf', 'stl', 'obj'])

// 3D 封闭/重格式（Loader 重或格式封闭，v1 不做）→ hex 兜底 + 系统程序打开承接
const KNOWN_MODEL_BINARY_EXTS = new Set([
  'fbx',
  'blend',
  'blend1',
  '3ds',
  'dae',
  'step',
  'stp',
  'ply',
  'usd',
  'usda',
  'usdc',
  'usdz',
])

// 已知二进制格式（未实现专属 viewer 的类型）→ 静态路由 hex 兜底。
// NUL 密度启发式覆盖不了 PDF/Office 这类「ASCII 结构 + 高熵压缩流」文件
// （实测 PDF 被当文本渲染乱码），按扩展名显式兜住——铁律 3 静态层。
// xlsx/xls 已升级专属 sheet viewer（SheetJS），不再进 hex 兜底。
const KNOWN_BINARY_EXTS = new Set([
  'doc',
  'ppt',
  'pptx',
  'zip',
  'rar',
  '7z',
  'gz',
  'tar',
  'bz2',
  'xz',
  'exe',
  'dll',
  'msi',
  'so',
  'dylib',
  'db',
  'sqlite',
  'sqlite3',
  'bin',
  'dat',
  'iso',
  'img',
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  ...KNOWN_MODEL_BINARY_EXTS,
])

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'])

const MEDIA_EXTS = new Set(['mp4', 'webm', 'mkv', 'mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'])

export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) {
    return ''
  }
  return name.slice(dot + 1).toLowerCase()
}

/** 静态路由：扩展名 → 预期 viewer（未知扩展一律先按 text 走，交给会话探测裁决） */
export function viewerKindForFile(name: string): ViewerKind {
  const ext = fileExtension(name)
  if (MARKDOWN_EXTS.has(ext)) return 'markdown'
  if (CSV_EXTS.has(ext)) return 'csv'
  if (SHEET_EXTS.has(ext)) return 'sheet'
  if (WORD_EXTS.has(ext)) return 'word'
  if (PDF_EXTS.has(ext)) return 'pdf'
  if (XMIND_EXTS.has(ext)) return 'xmind'
  if (MODEL_EXTS.has(ext)) return 'model'
  if (KNOWN_BINARY_EXTS.has(ext)) return 'binary'
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (MEDIA_EXTS.has(ext)) return 'media'
  return 'text'
}

/** 运行时修正：文本预期 + 会话报二进制 → hex 视图 */
export function resolveViewer(kind: ViewerKind, isBinary: boolean): ViewerKind {
  if (kind === 'text' && isBinary) return 'binary'
  return kind
}

/** 首页 MRU 的类型族（产品需求 §3.1 筛选维度） */
export type TypeFamily = 'code' | 'doc' | 'sheet' | 'image' | 'media' | 'other'

const FAMILY_CODE = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'vue',
  'rs',
  'py',
  'go',
  'java',
  'c',
  'h',
  'cpp',
  'cs',
  'rb',
  'php',
  'swift',
  'kt',
  'sh',
  'bat',
  'ps1',
  'json',
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'env',
  'xml',
  'html',
  'css',
  'scss',
  'less',
  'sql',
  'log',
  'gitignore',
  'lock',
])

const FAMILY_DOC = new Set(['doc', 'docx', 'pdf', 'ppt', 'pptx', 'rtf', 'odt', 'md', 'markdown', 'mdx'])
const FAMILY_SHEET = new Set(['csv', 'tsv', 'xls', 'xlsx'])

export function typeFamilyForFile(name: string): TypeFamily {
  const ext = fileExtension(name)
  if (FAMILY_CODE.has(ext)) return 'code'
  if (FAMILY_DOC.has(ext)) return 'doc'
  if (FAMILY_SHEET.has(ext)) return 'sheet'
  if (IMAGE_EXTS.has(ext)) return 'image'
  if (MEDIA_EXTS.has(ext)) return 'media'
  return 'other'
}
