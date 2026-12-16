import {
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
  AUDIO_EXTENSIONS,
  DOCUMENT_EXTENSIONS
} from '@pkg/config'

/**
 * 判断是否为图片文件
 */
export function isImageFile(ext: string): boolean {
  return IMAGE_EXTENSIONS.includes(ext.toLowerCase() as typeof IMAGE_EXTENSIONS[number])
}

/**
 * 判断是否为视频文件
 */
export function isVideoFile(ext: string): boolean {
  return VIDEO_EXTENSIONS.includes(ext.toLowerCase() as typeof VIDEO_EXTENSIONS[number])
}

/**
 * 判断是否为音频文件
 */
export function isAudioFile(ext: string): boolean {
  return AUDIO_EXTENSIONS.includes(ext.toLowerCase() as typeof AUDIO_EXTENSIONS[number])
}

/**
 * 判断是否为文档文件
 */
export function isDocumentFile(ext: string): boolean {
  return DOCUMENT_EXTENSIONS.includes(ext.toLowerCase() as typeof DOCUMENT_EXTENSIONS[number])
}
