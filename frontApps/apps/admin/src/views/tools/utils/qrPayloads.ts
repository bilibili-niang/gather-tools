// 二维码 payload 内核（W4 wifi-qrcode-generator）：各场景转标准 payload 字符串，纯函数

import { bridgeT } from '@pkg/utils'

export interface WifiQrInput {
  ssid: string
  password: string
  /** WPA/WPA2（默认）| WEP | nopass */
  encryption: 'WPA' | 'WEP' | 'nopass'
  hidden: boolean
}

/** 转义 WIFI: 格式中的 \ ; , : " */
const escapeWifi = (value: string): string => value.replace(/([\\;,:"])/g, '\\$1')

/** WiFi 配置 → WIFI: 标准二维码 payload（扫码直连） */
export function buildWifiPayload(input: WifiQrInput): string {
  if (!input.ssid.trim()) throw new Error(bridgeT('tools.ui.utils.qr.needSsid'))
  if (input.encryption !== 'nopass' && !input.password) throw new Error(bridgeT('tools.ui.utils.qr.needWifiPwd'))
  const parts = [
    `T:${input.encryption}`,
    `S:${escapeWifi(input.ssid)}`,
    ...(input.encryption === 'nopass' ? [] : [`P:${escapeWifi(input.password)}`]),
    ...(input.hidden ? ['H:true'] : [])
  ]
  return `WIFI:${parts.join(';')};;`
}

// —— vCard（联系人二维码，顺手能力）—— //

export interface VCardInput {
  name: string
  phone: string
  email?: string
  org?: string
}

export function buildVCardPayload(input: VCardInput): string {
  if (!input.name.trim()) throw new Error(bridgeT('tools.ui.utils.qr.needName'))
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${input.name}`, `N:${input.name};;;`]
  if (input.phone) lines.push(`TEL;TYPE=CELL:${input.phone}`)
  if (input.email) lines.push(`EMAIL:${input.email}`)
  if (input.org) lines.push(`ORG:${input.org}`)
  lines.push('END:VCARD')
  return lines.join('\n')
}
