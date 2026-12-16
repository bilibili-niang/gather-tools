// IP/MAC 数学内核（W2 网络类工具共用，纯函数）

// —— IPv4 基础 —— //

/** 点分十进制 → 32 位无符号整数；非法抛错 */
import { bridgeT } from '@pkg/utils'

export function parseIpv4(text: string): number {
  const parts = text.trim().split('.')
  if (parts.length !== 4) throw new Error(bridgeT('tools.ui.utils.ip.v4FourSeg'))
  let value = 0
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) throw new Error(bridgeT('tools.ui.utils.ip.badField', { f: part }))
    const n = Number(part)
    if (n > 255) throw new Error(bridgeT('tools.ui.utils.ip.fieldRange', { f: part }))
    value = value * 256 + n
  }
  return value >>> 0
}

export function formatIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join('.')
}

/** 前缀长度（0~32）→ 掩码；非法抛错 */
export function cidrToMask(cidr: number): number {
  if (!Number.isInteger(cidr) || cidr < 0 || cidr > 32) throw new Error(bridgeT('tools.ui.utils.ip.cidrRange'))
  if (cidr === 0) return 0
  return (0xffffffff << (32 - cidr)) >>> 0
}

export function maskToCidr(mask: number): number {
  // 数连续前导 1（clz32 只对全 1 尾掩码成立）
  let cidr = 0
  let rest = mask >>> 0
  while (cidr < 32 && (rest & 0x80000000) !== 0) {
    cidr += 1
    rest = (rest << 1) >>> 0
  }
  if (cidrToMask(cidr) !== mask) throw new Error(bridgeT('tools.ui.utils.ip.badMask'))
  return cidr
}

// —— 子网计算 —— //

export interface SubnetInfo {
  network: string
  broadcast: string
  mask: string
  wildcard: string
  cidr: number
  firstHost: string
  lastHost: string
  totalAddresses: number
  usableHosts: number
  binaryMask: string
}

export function calculateSubnet(ipText: string, cidr: number): SubnetInfo {
  const ip = parseIpv4(ipText)
  const mask = cidrToMask(cidr)
  const network = (ip & mask) >>> 0
  const broadcast = (network | (~mask >>> 0)) >>> 0
  const totalAddresses = 2 ** (32 - cidr)
  // /31 无主机位（点对点）、/32 单地址：两者均无「可用主机范围」扣头尾的惯例
  const usableHosts = cidr >= 31 ? totalAddresses : totalAddresses - 2
  const firstHost = cidr >= 31 ? network : network + 1
  const lastHost = cidr >= 31 ? broadcast : broadcast - 1
  const binaryMask = formatIpv4(mask)
    .split('.')
    .map((seg) => Number(seg).toString(2).padStart(8, '0'))
    .join('.')
  return {
    network: formatIpv4(network),
    broadcast: formatIpv4(broadcast),
    mask: formatIpv4(mask),
    wildcard: formatIpv4((~mask >>> 0)),
    cidr,
    firstHost: formatIpv4(firstHost >>> 0),
    lastHost: formatIpv4(lastHost >>> 0),
    totalAddresses,
    usableHosts,
    binaryMask
  }
}

/** 输入「a.b.c.d/n」或「a.b.c.d 掩码」解析为 ip + cidr */
export function parseCidrNotation(text: string): { ip: string; cidr: number } {
  const trimmed = text.trim()
  if (trimmed.includes('/')) {
    const [ip, suffix] = trimmed.split('/')
    const cidr = Number(suffix)
    if (!/^\d{1,2}$/.test(suffix) || !Number.isInteger(cidr) || cidr < 0 || cidr > 32) {
      throw new Error(bridgeT('tools.ui.utils.ip.cidrRange'))
    }
    return { ip, cidr }
  }
  if (trimmed.includes(' ')) {
    const [ip, maskText] = trimmed.split(/\s+/)
    return { ip, cidr: maskToCidr(parseIpv4(maskText)) }
  }
  return { ip: trimmed, cidr: 24 }
}

// —— 范围展开（起止 → CIDR 块，贪心对齐）—— //

export function rangeToCidrs(startText: string, endText: string): { cidrs: string[]; total: number } {
  let start = parseIpv4(startText)
  let end = parseIpv4(endText)
  if (start > end) [start, end] = [end, start]
  const cidrs: string[] = []
  let current = start
  while (current <= end) {
    // 块大小受两头约束：当前地址的对齐 与 剩余空间
    let blockSize = 1
    let prefix = 32
    while (prefix > 0) {
      const nextSize = blockSize * 2
      const aligned = current % nextSize === 0
      if (!aligned || current + nextSize - 1 > end) break
      blockSize = nextSize
      prefix -= 1
    }
    cidrs.push(`${formatIpv4(current)}/${prefix}`)
    current += blockSize
    if (cidrs.length > 100000) throw new Error(bridgeT('tools.ui.utils.ip.tooBig'))
  }
  return { cidrs, total: end - start + 1 }
}

// —— IPv4 格式转换 —— //

export function ipv4ToFormats(ipText: string): {
  decimal: string
  hexadecimal: string
  binary: string
  ipv6Mapped: string
  ipv6Short: string
  dword: string
} {
  const ip = parseIpv4(ipText)
  const hex = ip.toString(16).toUpperCase().padStart(8, '0')
  const hexGroups = hex.match(/../g)?.join(':') ?? ''
  return {
    decimal: String(ip),
    hexadecimal: `0x${hex}`,
    binary: ip.toString(2).padStart(32, '0').replace(/(.{8})(?=.)/g, '$1.'),
    ipv6Mapped: `::ffff:${formatIpv4(ip)}`,
    ipv6Short: `::ffff:${hexGroups}`,
    dword: String(ip >>> 0)
  }
}

// —— MAC —— //

export interface MacOptions {
  count: number
  /** 六段前缀（如 aa:bb:cc），空串不定制 */
  prefix: string
  upperCase: boolean
  separator: ':' | '-' | ''
}

export function generateMacAddresses(options: MacOptions, randomByte: () => number = () => {
  const buf = new Uint8Array(1)
  crypto.getRandomValues(buf)
  return buf[0]
}): string[] {
  const prefixBytes = options.prefix
    ? options.prefix.split(/[:\s-]+/).filter(Boolean).map((seg) => Number.parseInt(seg, 16))
    : []
  if (prefixBytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) {
    throw new Error(bridgeT('tools.ui.utils.ip.badHexPrefix'))
  }
  if (prefixBytes.length > 6) throw new Error(bridgeT('tools.ui.utils.ip.prefixMax6'))
  return Array.from({ length: options.count }, () => {
    const bytes = [
      ...prefixBytes,
      ...Array.from({ length: 6 - prefixBytes.length }, randomByte)
    ]
    let text = bytes.map((b) => b.toString(16).padStart(2, '0')).join(options.separator)
    if (options.upperCase) text = text.toUpperCase()
    return text
  })
}

// —— IPv6 ULA（MAC → EUI-64 接口标识 → fd00::/8 ULA）—— //
export interface UlaInfo {
  /** EUI-64 接口标识（含翻转的 U/L 位） */
  interfaceId: string
  /** fd00::/8 前缀下的完整 ULA 地址 */
  ula: string
  /** 可路由子网块（/48） */
  routeBlock: string
}

export function macToIpv6Ula(macText: string): UlaInfo {
  const parts = macText.trim().split(/[:\s-]+/).filter(Boolean)
  if (parts.length !== 6) throw new Error(bridgeT('tools.ui.utils.ip.macSixSeg'))
  const bytes = parts.map((seg) => Number.parseInt(seg, 16))
  if (bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) throw new Error(bridgeT('tools.ui.utils.ip.macBadByte'))
  // EUI-64：中缝插 ff:fe，首字节翻转 bit1（U/L 位）
  const eui = [bytes[0] ^ 0x02, bytes[1], bytes[2], 0xff, 0xfe, bytes[3], bytes[4], bytes[5]]
  const interfaceId = eui.map((b) => b.toString(16).padStart(2, '0')).join(':')
  return {
    interfaceId,
    ula: `fd00::${interfaceId}`,
    routeBlock: 'fd00::/48'
  }
}
