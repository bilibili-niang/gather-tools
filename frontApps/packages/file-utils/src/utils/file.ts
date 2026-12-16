/**
 * 文件相关工具函数
 */

/**
 * 获取文件扩展名
 * @param filename - 文件名
 * @returns 扩展名(小写,不含点)
 */
export function getFileExtension(filename: string): string {
  const ext = filename.split('.').pop()
  return ext ? ext.toLowerCase() : ''
}

/**
 * 格式化文件大小
 * @param bytes - 字节数
 * @returns 格式化后的大小字符串
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B'

  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

/**
 * 根据文件扩展名获取图标
 * @param extension - 文件扩展名(不含点)
 * @returns Material Design Icons 图标名称
 */
export function getFileIcon(extension: string): string {
  const ext = extension.toLowerCase()
  const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'svg']
  const docExts = ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'xls', 'xlsx', 'ppt', 'pptx']
  const videoExts = ['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm']
  const audioExts = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a']
  const archiveExts = ['zip', 'rar', '7z', 'tar', 'gz', 'bz2']
  const codeExts = ['js', 'ts', 'jsx', 'tsx', 'vue', 'html', 'css', 'scss', 'json', 'xml', 'py', 'java', 'cpp', 'c', 'h', 'go', 'rs', 'php', 'rb']

  if (imageExts.includes(ext)) return 'mdi-image'
  if (docExts.includes(ext)) return 'mdi-file-document'
  if (videoExts.includes(ext)) return 'mdi-video'
  if (audioExts.includes(ext)) return 'mdi-music'
  if (archiveExts.includes(ext)) return 'mdi-zip-box'
  if (codeExts.includes(ext)) return 'mdi-code-json'

  return 'mdi-file'
}

/**
 * 文件分类类型
 */
export type FileCategory = 'images' | 'documents' | 'code' | 'videos' | 'audio' | 'archives' | 'executables' | 'other'

/**
 * 扩展名到分类的映射
 */
export const EXTENSION_TO_CATEGORY: Record<string, FileCategory> = {
  // 图片
  jpg: 'images', jpeg: 'images', png: 'images', gif: 'images', bmp: 'images',
  webp: 'images', svg: 'images', ico: 'images', tif: 'images', tiff: 'images',
  // 文档
  pdf: 'documents', doc: 'documents', docx: 'documents', xls: 'documents',
  xlsx: 'documents', ppt: 'documents', pptx: 'documents', txt: 'documents',
  md: 'documents', rtf: 'documents', csv: 'documents',
  // 代码
  js: 'code', jsx: 'code', ts: 'code', tsx: 'code', vue: 'code',
  html: 'code', htm: 'code', css: 'code', scss: 'code', sass: 'code',
  json: 'code', xml: 'code', py: 'code', java: 'code', cpp: 'code',
  c: 'code', h: 'code', go: 'code', rs: 'code', php: 'code', rb: 'code',
  // 视频
  mp4: 'videos', avi: 'videos', mkv: 'videos', mov: 'videos',
  wmv: 'videos', flv: 'videos', webm: 'videos', m4v: 'videos',
  // 音频
  mp3: 'audio', wav: 'audio', flac: 'audio', aac: 'audio',
  ogg: 'audio', wma: 'audio', m4a: 'audio',
  // 压缩包
  zip: 'archives', rar: 'archives', '7z': 'archives', tar: 'archives',
  gz: 'archives', bz2: 'archives',
  // 可执行文件
  exe: 'executables', msi: 'executables', dmg: 'executables',
  apk: 'executables', app: 'executables'
}

/**
 * 获取文件分类
 * @param filename - 文件名或扩展名
 * @returns 文件分类
 */
export function getFileCategory(filename: string): FileCategory {
  const ext = getFileExtension(filename)
  return EXTENSION_TO_CATEGORY[ext] || 'other'
}

/**
 * 获取分类的显示名称
 * @param category - 分类键名
 */
export function getCategoryDisplayName(category: FileCategory): string {
  const names: Record<FileCategory, string> = {
    images: '图片',
    documents: '文档',
    code: '代码',
    videos: '视频',
    audio: '音频',
    archives: '压缩包',
    executables: '可执行文件',
    other: '其他'
  }
  return names[category] || '其他'
}
