// 安全工具内核（W2 token/hash/ulid/hmac 工具共用，纯函数）
// MD5/SHA-224 为手写实现（SubtleCrypto 不支持）；SHA-1/256/384/512/HMAC 走 WebCrypto

// —— 随机令牌 —— //

import { bridgeT } from '@pkg/utils'

export interface TokenCharset {
  digits: boolean
  lowercase: boolean
  uppercase: boolean
  symbols: boolean
}

const TOKEN_DIGITS = '0123456789'
const TOKEN_LOWER = 'abcdefghijklmnopqrstuvwxyz'
const TOKEN_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const TOKEN_SYMBOLS = '!@#$%^&*_-+='

export function buildTokenAlphabet(charset: TokenCharset): string {
  let alphabet = ''
  if (charset.digits) alphabet += TOKEN_DIGITS
  if (charset.lowercase) alphabet += TOKEN_LOWER
  if (charset.uppercase) alphabet += TOKEN_UPPER
  if (charset.symbols) alphabet += TOKEN_SYMBOLS
  if (!alphabet) throw new Error(bridgeT('tools.ui.utils.security.needCharset'))
  return alphabet
}

/** crypto 随机令牌（拒绝采样避免取模偏置） */
export function generateToken(length: number, alphabet: string): string {
  const max = 256 - (256 % alphabet.length)
  let result = ''
  const bytes = new Uint8Array(length * 2)
  crypto.getRandomValues(bytes)
  for (let i = 0; result.length < length && i < bytes.length; i += 1) {
    if (bytes[i] < max) result += alphabet[bytes[i] % alphabet.length]
  }
  if (result.length < length) {
    // 理论上 length*2 字节足够；兜底再取一轮
    return generateToken(length, alphabet)
  }
  return result
}

// —— ULID（Crockford base32：10 字符时间戳 + 16 字符随机）—— //

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export function encodeUlidTime(ms: number): string {
  let rest = ms
  let out = ''
  for (let i = 0; i < 10; i += 1) {
    out = CROCKFORD[rest % 32] + out
    rest = Math.floor(rest / 32)
  }
  return out
}

export function generateUlid(now = Date.now()): string {
  const random = new Uint8Array(10)
  crypto.getRandomValues(random)
  let rand = ''
  for (let i = 0; i < 16; i += 1) {
    // 每 5 bit 取一个字符：80 bit = 10 字节 → 16 字符
    const bitPos = i * 5
    const byteIndex = Math.floor(bitPos / 8)
    const bitOffset = bitPos % 8
    let value: number
    if (bitOffset <= 3) {
      value = (random[byteIndex] >> (3 - bitOffset)) & 0x1f
    } else {
      const hi = (random[byteIndex] << 8) | random[byteIndex + 1]
      value = (hi >> (11 - bitOffset)) & 0x1f
    }
    rand += CROCKFORD[value]
  }
  return encodeUlidTime(now) + rand
}

// —— HMAC（WebCrypto，async）—— //

export type HmacAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512'

export async function computeHmac(message: string, key: string, algorithm: HmacAlgorithm): Promise<string> {
  const encoder = new TextEncoder()
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: algorithm },
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(message))
  return bufferToHex(signature)
}

// —— WebCrypto 摘要（SHA-1/256/384/512）—— //

export async function digestWith(algorithm: 'SHA-1' | 'SHA-256' | 'SHA-384' | 'SHA-512', text: string): Promise<string> {
  const buffer = await crypto.subtle.digest(algorithm, new TextEncoder().encode(text))
  return bufferToHex(buffer)
}

const bufferToHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')

// —— MD5（手写经典实现，RFC 1321）—— //

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
]

const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32))

const rotl = (x: number, c: number) => (x << c) | (x >>> (32 - c))

export function md5(input: string): string {
  const msg = new TextEncoder().encode(input)
  // 填充：0x80 + 0* + 8 字节位长（小端）
  const bitLen = msg.length * 8
  const paddedLength = (((msg.length + 8) >> 6) + 1) << 6
  const bytes = new Uint8Array(paddedLength)
  bytes.set(msg)
  bytes[msg.length] = 0x80
  const view = new DataView(bytes.buffer)
  view.setUint32(paddedLength - 8, bitLen >>> 0, true)
  view.setUint32(paddedLength - 4, Math.floor(bitLen / 2 ** 32), true)

  let a0 = 0x67452301
  let b0 = 0xefcdab89
  let c0 = 0x98badcfe
  let d0 = 0x10325476

  for (let chunk = 0; chunk < paddedLength; chunk += 64) {
    const m = Array.from({ length: 16 }, (_, i) => view.getUint32(chunk + i * 4, true))
    let a = a0
    let b = b0
    let c = c0
    let d = d0
    for (let i = 0; i < 64; i += 1) {
      let f: number
      let g: number
      if (i < 16) {
        f = (b & c) | (~b & d)
        g = i
      } else if (i < 32) {
        f = (d & b) | (~d & c)
        g = (5 * i + 1) % 16
      } else if (i < 48) {
        f = b ^ c ^ d
        g = (3 * i + 5) % 16
      } else {
        f = c ^ (b | ~d)
        g = (7 * i) % 16
      }
      f = (f + a + MD5_K[i] + m[g]) >>> 0
      a = d
      d = c
      c = b
      b = (b + rotl(f, MD5_S[i])) >>> 0
    }
    a0 = (a0 + a) >>> 0
    b0 = (b0 + b) >>> 0
    c0 = (c0 + c) >>> 0
    d0 = (d0 + d) >>> 0
  }
  const out = new DataView(new ArrayBuffer(16))
  out.setUint32(0, a0, true)
  out.setUint32(4, b0, true)
  out.setUint32(8, c0, true)
  out.setUint32(12, d0, true)
  return bufferToHex(out.buffer)
}

// —— SHA-224（手写：SHA-256 逻辑 + 224 位 IV + 截断）—— //

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]

const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

function sha256Core(bytes: Uint8Array, h0: number[]): number[] {
  const bitLen = bytes.length * 8
  const paddedLength = (((bytes.length + 8) >> 6) + 1) << 6
  const padded = new Uint8Array(paddedLength)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  // SHA-2 位长为大端 64 位（高 32 位对现实输入恒为 0）
  view.setUint32(paddedLength - 4, bitLen >>> 0, false)

  const h = [...h0]
  const w = new Array<number>(64)

  for (let chunk = 0; chunk < paddedLength; chunk += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(chunk + i * 4, false)
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0
    h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0
    h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0
    h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0
    h[7] = (h[7] + hh) >>> 0
  }
  return h
}

const SHA224_IV = [
  0xc1059ed8, 0x367cd507, 0x3070dd17, 0xf70e5939, 0xffc00b31, 0x68581511, 0x64f98fa7, 0xbefa4fa4
]

export function sha224(input: string): string {
  const h = sha256Core(new TextEncoder().encode(input), SHA224_IV)
  return h.slice(0, 7).map((x) => x.toString(16).padStart(8, '0')).join('')
}
