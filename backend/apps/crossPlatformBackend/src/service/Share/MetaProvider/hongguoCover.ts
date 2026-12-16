/**
 * 红果 HEIC 封面 → JPG → R2 转码工具（2026-12-13）
 *
 * 背景：红果 Provider 返回的 cover_url 是 HEVC 编码的 HEIC（p3-reading-sign.fqnovelpic.com），
 * 浏览器（Chrome/Edge 桌面版）无法解码 → 卡片裂图「海报加载失败」。本工具在服务端转码成
 * JPG 存 R2，返回 img.fight4beauty.com 的完整 URL（已生产验证的展示链路，前端零改动）。
 *
 * 技术选型实测（见 .docs/12-13/红果HEIC海报裂图修复方案.md §2）：
 * - sharp 自带 libheif 缺 HEVC 插件，解不了；
 * - 生产 ffmpeg 5.1 无 HEIF demuxer；
 * - libheif-js（libheif 的 wasm 移植，内置 libde265）能解 HEVC HEIC → RGBA raw，
 *   再喂给 sharp 压 JPG（长边 ≤640, quality 80 mozjpeg）。纯 JS+wasm，pnpm 装，零 apt 维护。
 *
 * key 规范：affordable-drama/<md5A>/<md5B>-0s.jpg，严格匹配 poster-proxy Worker 放行正则
 * （实测自定义子目录会被 Worker 400 拒绝）。两段 md5 都基于「去掉签名 query 的干净 URL」——
 * 红果 x-signature/x-expires 带时效、同一封面每次签名不同，若含签名入 hash 会导致 R2 对象膨胀，
 * 故必须去签名后取哈希，保证存量回填与增量入库收敛到同一 key。
 *
 * 失败降级：下载/解码/上传任一环节失败 → 返回原 URL，不阻断主流程（最坏维持现状裂图，
 * 而非绑定失败）。进程内并发去重：同 URL 同时触发只转一次。
 */
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import type libheifType from 'libheif-js'
import {
  coverObjectExists,
  coverPublicUrl,
  isR2Configured,
  putCoverObject
} from '@/service/Share/FrameCoverService/r2Client'
import { warn as logWarn } from '@/config/log4j'

/** 封面长边上限（首页卡片小图，与截帧封面同口径） */
const COVER_MAX_EDGE = 640
/** 下载超时（红果 CDN 签名直链，实测 0.1~0.5s） */
const FETCH_TIMEOUT_MS = 20_000
/** libheif-js 懒加载（wasm 包较大，首次调用才加载，避免启动开销） */
let libheifPromise: Promise<typeof libheifType> | null = null
/** 进程内并发去重：key → 转码 Promise */
const inflight = new Map<string, Promise<string>>()

function md5(s: string): string {
  return createHash('md5').update(s).digest('hex')
}

/** 判断一个 URL 是否是需转码的 HEIC 封面 */
export function isHeicCoverUrl(url: string | null | undefined): boolean {
  if (!url) return false
  return /^https?:\/\/[^\s]+?\.heic(\?|$)/i.test(url)
}

/** 去掉签名 query 的干净 URL（签名带时效，不能参与 key 哈希） */
function stripSignature(url: string): string {
  const q = url.indexOf('?')
  return q > 0 ? url.slice(0, q) : url
}

/** R2 对象 key（严格匹配 Worker 放行正则，md5 均为 32 位小写 hex）。
 *  两段哈希都基于去签名 URL：同一封面即使签名时效变化也落到同一 key，R2 不膨胀。 */
export function hongguoCoverKey(url: string): string {
  const clean = stripSignature(url)
  return `affordable-drama/${md5(clean)}/${md5(`hg:${clean}`)}-0s.jpg`
}

async function getLibheif(): Promise<typeof libheifType> {
  if (!libheifPromise) {
    libheifPromise = import('libheif-js').then((m) => (m.default ?? m) as typeof libheifType).catch((err) => {
      libheifPromise = null
      throw err
    })
  }
  return libheifPromise
}

/**
 * 下载 HEIC → 服务端转 JPG Buffer（不落盘，全内存）。
 * libheif-js 解码出 RGBA raw，sharp raw 输入压成 JPG。
 */
export async function heicToJpgBuffer(heicUrl: string): Promise<Buffer> {
  const res = await fetch(heicUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  })
  if (!res.ok) throw new Error(`HEIC 下载失败 HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) throw new Error('HEIC 下载为空')

  // 魔数嗅探：红果 CDN 存在后缀 .heic 但实际返回 JPG 的变体模板（如 superreso-aifit，
  // 2026-12-13 实测 content-type=image/jpeg、magic ffd8ff）。这类图浏览器本就能解，
  // 但 libheif 会因缺 ftyp box 解码失败 → 降级保留原签名 URL（过期后裂图）。
  // 统一走 sharp 压成标准 JPG，存 R2 一劳永逸；同时兼容 PNG/WebP 变体。
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  const isPng = buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG'
  const isWebp = buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
  if (isJpeg || isPng || isWebp) {
    return sharp(buf)
      .resize({ width: COVER_MAX_EDGE, height: COVER_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer()
  }

  const libheif = await getLibheif()
  const decoder = new libheif.HeifDecoder()
  const images = decoder.decode(buf)
  const image = images?.[0]
  if (!image) throw new Error('HEIC 解码无图像')

  const width = image.get_width()
  const height = image.get_height()
  if (!width || !height) throw new Error('HEIC 解码尺寸非法')

  const rgba = await new Promise<Uint8ClampedArray>((resolve, reject) => {
    image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (data) => {
      if (!data) reject(new Error('HEIC display 失败'))
      else resolve(data.data as Uint8ClampedArray)
    })
  })

  return sharp(Buffer.from(rgba), { raw: { width, height, channels: 4 } })
    .resize({ width: COVER_MAX_EDGE, height: COVER_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer()
}

/**
 * HEIC 封面 URL → R2 JPG 完整 URL（主入口）。
 * - 非 HEIC URL 原样返回（将来红果改返回 jpg 时零改动兼容）；
 * - R2 未配置 / 已存在对象 / 转码失败均有兜底，绝不抛错给调用方；
 * - 同 URL 并发调用去重（inflight）。
 */
export async function hongguoCoverToR2(heicUrl: string | null | undefined): Promise<string | null> {
  if (!heicUrl) return null
  if (!isHeicCoverUrl(heicUrl)) return heicUrl
  if (!isR2Configured()) {
    logWarn('[HongguoCover] R2 未配置，HEIC 封面保留原 URL')
    return heicUrl
  }

  const key = hongguoCoverKey(heicUrl)
  const existing = inflight.get(key)
  if (existing) return existing

  const task = (async (): Promise<string> => {
    try {
      if (await coverObjectExists(key)) return coverPublicUrl(key)
      const jpg = await heicToJpgBuffer(heicUrl)
      await putCoverObject(key, jpg)
      return coverPublicUrl(key)
    } catch (err: any) {
      logWarn(`[HongguoCover] 转码失败，保留原 URL: ${String(err?.message || err).slice(0, 160)}`)
      return heicUrl
    } finally {
      inflight.delete(key)
    }
  })()
  inflight.set(key, task)
  return task
}
