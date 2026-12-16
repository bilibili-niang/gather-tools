// MIME 类型速查数据（E 类内容页）
import type { MemoSection } from '../components/ContentMemoShell/index'

export const MIME_MEMO: MemoSection[] = [
  {
    id: 'doc',
    title: '文档',
    items: [
      { term: 'text/html', desc: '.html / .htm' },
      { term: 'text/css', desc: '.css' },
      { term: 'text/javascript', desc: '.js / .mjs' },
      { term: 'application/json', desc: '.json' },
      { term: 'text/plain', desc: '.txt' },
      { term: 'text/csv', desc: '.csv（Excel 打开注意 BOM）' },
      { term: 'text/markdown', desc: '.md / .markdown' },
      { term: 'application/pdf', desc: '.pdf' },
      { term: 'application/xml', desc: '.xml' },
      { term: 'application/yaml', desc: '.yaml / .yml（部分系统认 x-yaml）' },
      { term: 'application/msword', desc: '.doc' },
      { term: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', desc: '.docx' },
      { term: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', desc: '.xlsx' },
      { term: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', desc: '.pptx' }
    ]
  },
  {
    id: 'image',
    title: '图片',
    items: [
      { term: 'image/jpeg', desc: '.jpg / .jpeg' },
      { term: 'image/png', desc: '.png' },
      { term: 'image/gif', desc: '.gif' },
      { term: 'image/webp', desc: '.webp' },
      { term: 'image/svg+xml', desc: '.svg' },
      { term: 'image/x-icon', desc: '.ico' },
      { term: 'image/avif', desc: '.avif' },
      { term: 'image/bmp', desc: '.bmp' }
    ]
  },
  {
    id: 'media',
    title: '音视频',
    items: [
      { term: 'audio/mpeg', desc: '.mp3' },
      { term: 'audio/wav', desc: '.wav' },
      { term: 'audio/ogg', desc: '.ogg' },
      { term: 'video/mp4', desc: '.mp4' },
      { term: 'video/webm', desc: '.webm' },
      { term: 'video/quicktime', desc: '.mov' },
      { term: 'video/x-msvideo', desc: '.avi' }
    ]
  },
  {
    id: 'archive-other',
    title: '压缩与其它',
    items: [
      { term: 'application/zip', desc: '.zip' },
      { term: 'application/x-tar', desc: '.tar' },
      { term: 'application/gzip', desc: '.gz' },
      { term: 'application/x-7z-compressed', desc: '.7z' },
      { term: 'application/x-rar-compressed', desc: '.rar' },
      { term: 'font/woff2', desc: '.woff2（web 字体首选）' },
      { term: 'application/octet-stream', desc: '未知二进制（下载场景兜底）' },
      { term: 'multipart/form-data', desc: '表单上传文件（带 boundary）' },
      { term: 'application/x-www-form-urlencoded', desc: '表单默认（键值对）' }
    ]
  }
]
