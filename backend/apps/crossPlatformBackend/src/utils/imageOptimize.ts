import fs from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import { warn as logWarn } from '@/config/log4j'

/**
 * 图片压缩管线（步骤 5）
 *
 * 契约（见 .docs/11-06/后端Node商业化技术升级实施方案.md §2，media 代理实现）：
 *   export async function optimizeImageFile(absPath: string): Promise<{ before: number; after: number }>
 *
 * 设计原则：压缩是"尽力而为"，任何跳过/失败都不抛出、不阻塞上传链路；
 * 压缩为原地替换（同目录临时文件 + fs.rename 原子改名），文件名与 URL 契约不变。
 */

/** 触发压缩的最小文件体积：小于 100KB 的图片压缩收益低，直接跳过 */
export const MIN_OPTIMIZE_BYTES = 100 * 1024

/** 长边上限：宽或高超过 2000px 的图片先等比缩小（只缩不放） */
export const MAX_DIMENSION = 2000

/** 大图异步队列阈值：超过 2MB 的图片由 controller 优先入队（无 Redis 时回退同步） */
export const QUEUE_THRESHOLD_BYTES = 2 * 1024 * 1024

/**
 * 压缩结果
 * before = 处理前字节数；after = 处理后字节数（跳过/失败时两者相等）
 */
export interface OptimizeResult {
  before: number
  after: number
}

/**
 * 判断一个上传文件是否值得参与压缩（controller 层粗筛纯函数，便于单测）
 * 规则：mime 必须为 image/* 且体积 ≥ 100KB
 * @param mime 上传文件的 mimetype（可为空）
 * @param size 上传文件体积（字节，可为空）
 */
export function shouldOptimize(mime: string | undefined, size: number | undefined): boolean {
  // 非图片直接跳过
  if (!mime || !mime.startsWith('image/')) return false
  // 小于 100KB 不值得压缩
  if (!size || size < MIN_OPTIMIZE_BYTES) return false
  return true
}

/**
 * 原地压缩一张图片文件（jpeg/png/webp）
 *
 * 规则：
 * - jpeg → quality 82 + progressive + mozjpeg（并按 EXIF 自动校正方向）
 * - png  → palette + quality 80 + compressionLevel 9
 * - webp → quality 82
 * - 宽或高 > 2000px 时先 resize(inside + withoutEnlargement) 等比缩小
 * - 小于 100KB / 非图片 / 处理失败 → 跳过，返回原尺寸，不抛错
 * - 写同目录临时文件 <name>.opt-tmp.<ext> 后 fs.rename 原子替换
 *   （临时文件必须与目标同目录，跨盘 rename 会失败）
 *
 * @param absPath 图片绝对路径
 * @returns 压缩前后字节数
 */
export async function optimizeImageFile(absPath: string): Promise<OptimizeResult> {
  let before = 0
  try {
    const stat = await fs.stat(absPath)
    before = stat.size

    // 小于 100KB 不值得压缩，直接返回原尺寸
    if (before < MIN_OPTIMIZE_BYTES) {
      return { before, after: before }
    }

    // Windows 关键点：sharp 按路径读文件时 libvips 会持有句柄直到 GC，
    // 此时 fs.rename 覆盖原文件会 EPERM/EBUSY。改为先把原文件读入 Buffer，
    // sharp 全程只碰 Buffer，原文件在 rename 覆盖前不被任何句柄锁定。
    const input = await fs.readFile(absPath)

    // 用 sharp 读 metadata 判断真实格式（比扩展名可靠）
    const meta = await sharp(input).metadata()
    const format = (meta.format || '').toLowerCase()
    const pipeline = sharp(input)

    if (format === 'jpeg') {
      // rotate() 无参 = 按 EXIF orientation 自动校正方向并抹掉该标记
      pipeline.rotate().jpeg({ quality: 82, progressive: true, mozjpeg: true })
    } else if (format === 'png') {
      pipeline.png({ palette: true, quality: 80, compressionLevel: 9 })
    } else if (format === 'webp') {
      pipeline.webp({ quality: 82 })
    } else {
      // 非 jpeg/png/webp（gif 动图 / bmp / avif 等）暂不支持，跳过返回原尺寸
      return { before, after: before }
    }

    // 长边超 2000px 先等比缩小：fit inside 保证不裁切，withoutEnlargement 保证只缩不放
    if ((meta.width && meta.width > MAX_DIMENSION) || (meta.height && meta.height > MAX_DIMENSION)) {
      pipeline.resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
    }

    // 临时文件建在同目录（保证 fs.rename 同盘原子替换），命名 <name>.opt-tmp.<ext>
    const ext = path.extname(absPath) || ''
    const tmpPath = `${absPath}.opt-tmp${ext}`
    try {
      await pipeline.toFile(tmpPath)
      await fs.rename(tmpPath, absPath)
    } finally {
      // rename 成功后临时文件已不存在；失败时兜底清理残留，吞错不影响主流程
      await fs.unlink(tmpPath).catch(() => {})
    }

    const afterStat = await fs.stat(absPath)
    return { before, after: afterStat.size }
  } catch (e) {
    // 压缩是尽力而为：损坏文件/非图片/任何异常都不抛出，返回原尺寸保证上传不受影响
    logWarn(`[imageOptimize] 图片压缩失败已跳过 file=${absPath}: ${(e as Error)?.message}`)
    return { before, after: before }
  }
}
