/**
 * 视频截帧器（2026-12-12）
 *
 * 职责：把一段 MP4 Buffer（视频头，moov 在前）截成一张可用作封面的 jpg。
 * 依赖系统 ffmpeg/ffprobe（生产容器需 apt 安装，见方案 §4.1）；不引入 fluent-ffmpeg。
 *
 * 选帧策略（PoC 实测 .docs/12-12/短剧封面截帧富化方案.md §2）：
 * - 开头 3~15s 已是正片画面（样帧 3s/12s 均为清晰正片，非片头/logo/黑屏）；
 * - 逐时间点尝试：取帧 → 用信号方差/黑色占比粗判，命中可用帧即返回；
 * - 全部失败（黑屏/片头）返回 null 由上层记 notFound，不硬塞废图。
 *
 * 关键：ffmpeg 只喂 Buffer 经 stdin（临时文件走 os.tmpdir 同盘），避免句柄占用；
 * 输出 jpg 走 stdout 收集，sharp 压缩到长边 ≤640、quality 78（封面小图，省 R2 配额）。
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import sharp from 'sharp'
import { warn as logWarn } from '@/config/log4j'

/** 候选取帧时间点（秒）：从正片区由近及远，命中即止 */
export const FRAME_CANDIDATE_SECONDS = [3, 6, 10, 15] as const
/** 视频头拉取字节数（moov 在前，2MB 足够解析；PoC 实测 9MB 视频头 2MB 即可截帧） */
export const VIDEO_HEAD_BYTES = 2 * 1024 * 1024
/** 输出封面长边上限（首页卡片小图，无需 1080p） */
const COVER_MAX_EDGE = 640
/** ffmpeg 可执行路径（env 可覆盖；默认走 PATH） */
const FFMPEG_BIN = (process.env.FFMPEG_BIN || 'ffmpeg').trim()

export interface GrabResult {
  /** 压缩后的 jpg buffer */
  jpg: Buffer
  /** 实际取帧时间点（秒），写入 key 保证幂等 */
  frameSec: number
}

/** 探测 ffmpeg 是否可用（任务入口校验，缺失时给明确指引） */
export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    const code = await runProcess(FFMPEG_BIN, ['-version'], undefined)
    return code === 0
  } catch {
    return false
  }
}

/** 从单个时间点取帧，返回原始 jpg Buffer（未经 sharp 压缩） */
function extractFrameAt(videoPath: string, sec: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    const args = [
      '-y', '-loglevel', 'error',
      '-ss', String(sec), '-i', videoPath, '-frames:v', '1',
      '-vf', 'scale=-2:360', '-q:v', '4', '-f', 'image2pipe', '-vcodec', 'mjpeg', 'pipe:1'
    ]
    const child = spawn(FFMPEG_BIN, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const chunks: Buffer[] = []
    let stderr = ''
    child.stdout.on('data', (d: Buffer) => chunks.push(d))
    child.stderr.on('data', (d: Buffer) => { stderr += d.toString('utf8') })
    child.on('error', (e) => { logWarn(`[FrameGrabber] ffmpeg 启动失败: ${e.message}`); resolve(null) })
    child.on('close', (code) => {
      if (code !== 0 || !chunks.length) { resolve(null); return }
      resolve(Buffer.concat(chunks))
    })
    void stderr
  })
}

/** 判断一张 jpg 是否为"可用帧"：非全黑、非纯色、尺寸达标。
 *  用 sharp stats 的通道标准差判定——正片画面有明显明暗/色彩变化，黑屏/纯色 std 极低。 */
async function isUsableFrame(jpg: Buffer): Promise<boolean> {
  try {
    const img = sharp(jpg)
    const meta = await img.metadata()
    if (!meta.width || !meta.height || meta.width < 100 || meta.height < 100) return false
    const { channels } = await img.stats()
    // 取三通道标准差的均值；正片通常 > 8，黑屏/纯色 < 3
    const std = (channels.slice(0, 3).reduce((s, c) => s + c.stdev, 0) / 3)
    return std >= 5
  } catch {
    return false
  }
}

/** 运行外部进程，仅返回退出码（用于 -version 探测） */
function runProcess(bin: string, args: string[], _input: Buffer | undefined): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'ignore'] })
    child.on('error', reject)
    child.on('close', (code) => resolve(code ?? -1))
  })
}

/**
 * 从视频头 Buffer 截一张可用封面。
 * @param headBuffer 视频头（含 moov，前 2MB）
 * @returns 压缩后 jpg + 取帧秒；无可用帧返回 null
 */
export async function grabCoverFromHead(headBuffer: Buffer): Promise<GrabResult | null> {
  if (!(await isFfmpegAvailable())) {
    throw new Error('生产容器未安装 ffmpeg：需在容器内 apt-get install ffmpeg（Debian 12）或配置 FFMPEG_BIN')
  }
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'frame-cover-'))
  const videoPath = path.join(tmpDir, 'head.mp4')
  try {
    await fs.writeFile(videoPath, headBuffer)
    for (const sec of FRAME_CANDIDATE_SECONDS) {
      const raw = await extractFrameAt(videoPath, sec)
      if (!raw || !(await isUsableFrame(raw))) continue
      // sharp 压缩：等比缩到长边 ≤640，jpeg quality 78 progressive
      const jpg = await sharp(raw)
        .resize({ width: COVER_MAX_EDGE, height: COVER_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 78, progressive: true, mozjpeg: true })
        .toBuffer()
      return { jpg, frameSec: sec }
    }
    return null
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
}
