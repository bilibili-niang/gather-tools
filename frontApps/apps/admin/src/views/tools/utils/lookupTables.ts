// 查询类内核（W5 iban / phone / mac-lookup 共用，纯函数）
import { bridgeT } from '@pkg/utils'

// —— IBAN（ISO 13616：格式 + mod-97 校验）—— //

/** 国家代码 → 总长度与格式提示（主流国家） */
const IBAN_LENGTHS: Record<string, { length: number; hint: string }> = {
  AD: { length: 24, hint: 'tools.ui.utils.iban.country.AD' }, AE: { length: 23, hint: 'tools.ui.utils.iban.country.AE' }, AL: { length: 28, hint: 'tools.ui.utils.iban.country.AL' },
  AT: { length: 20, hint: 'tools.ui.utils.iban.country.AT' }, AU: { length: 0, hint: 'tools.ui.utils.iban.country.AU' },
  BA: { length: 20, hint: 'tools.ui.utils.iban.country.BA' }, BE: { length: 16, hint: 'tools.ui.utils.iban.country.BE' }, BG: { length: 22, hint: 'tools.ui.utils.iban.country.BG' },
  BR: { length: 29, hint: 'tools.ui.utils.iban.country.BR' }, CH: { length: 21, hint: 'tools.ui.utils.iban.country.CH' }, CY: { length: 28, hint: 'tools.ui.utils.iban.country.CY' },
  CZ: { length: 24, hint: 'tools.ui.utils.iban.country.CZ' }, DE: { length: 22, hint: 'tools.ui.utils.iban.country.DE' }, DK: { length: 18, hint: 'tools.ui.utils.iban.country.DK' },
  EE: { length: 20, hint: 'tools.ui.utils.iban.country.EE' }, ES: { length: 24, hint: 'tools.ui.utils.iban.country.ES' }, FI: { length: 18, hint: 'tools.ui.utils.iban.country.FI' },
  FR: { length: 27, hint: 'tools.ui.utils.iban.country.FR' }, GB: { length: 22, hint: 'tools.ui.utils.iban.country.GB' }, GE: { length: 22, hint: 'tools.ui.utils.iban.country.GE' },
  GR: { length: 27, hint: 'tools.ui.utils.iban.country.GR' }, HR: { length: 21, hint: 'tools.ui.utils.iban.country.HR' }, HU: { length: 28, hint: 'tools.ui.utils.iban.country.HU' },
  IE: { length: 22, hint: 'tools.ui.utils.iban.country.IE' }, IL: { length: 23, hint: 'tools.ui.utils.iban.country.IL' }, IS: { length: 26, hint: 'tools.ui.utils.iban.country.IS' },
  IT: { length: 27, hint: 'tools.ui.utils.iban.country.IT' }, JO: { length: 30, hint: 'tools.ui.utils.iban.country.JO' }, KW: { length: 30, hint: 'tools.ui.utils.iban.country.KW' },
  KZ: { length: 20, hint: 'tools.ui.utils.iban.country.KZ' }, LB: { length: 28, hint: 'tools.ui.utils.iban.country.LB' }, LI: { length: 21, hint: 'tools.ui.utils.iban.country.LI' },
  LT: { length: 20, hint: 'tools.ui.utils.iban.country.LT' }, LU: { length: 20, hint: 'tools.ui.utils.iban.country.LU' }, LV: { length: 21, hint: 'tools.ui.utils.iban.country.LV' },
  MC: { length: 27, hint: 'tools.ui.utils.iban.country.MC' }, MD: { length: 24, hint: 'tools.ui.utils.iban.country.MD' }, ME: { length: 22, hint: 'tools.ui.utils.iban.country.ME' },
  MK: { length: 19, hint: 'tools.ui.utils.iban.country.MK' }, MT: { length: 31, hint: 'tools.ui.utils.iban.country.MT' }, MU: { length: 30, hint: 'tools.ui.utils.iban.country.MU' },
  NL: { length: 18, hint: 'tools.ui.utils.iban.country.NL' }, NO: { length: 15, hint: 'tools.ui.utils.iban.country.NO' }, PK: { length: 24, hint: 'tools.ui.utils.iban.country.PK' },
  PL: { length: 28, hint: 'tools.ui.utils.iban.country.PL' }, PT: { length: 25, hint: 'tools.ui.utils.iban.country.PT' }, QA: { length: 29, hint: 'tools.ui.utils.iban.country.QA' },
  RO: { length: 24, hint: 'tools.ui.utils.iban.country.RO' }, RS: { length: 22, hint: 'tools.ui.utils.iban.country.RS' }, SA: { length: 24, hint: 'tools.ui.utils.iban.country.SA' },
  SE: { length: 24, hint: 'tools.ui.utils.iban.country.SE' }, SI: { length: 19, hint: 'tools.ui.utils.iban.country.SI' }, SK: { length: 24, hint: 'tools.ui.utils.iban.country.SK' },
  SM: { length: 27, hint: 'tools.ui.utils.iban.country.SM' }, TN: { length: 24, hint: 'tools.ui.utils.iban.country.TN' }, TR: { length: 26, hint: 'tools.ui.utils.iban.country.TR' },
  UA: { length: 29, hint: 'tools.ui.utils.iban.country.UA' }, VA: { length: 22, hint: 'tools.ui.utils.iban.country.VA' }
}

export interface IbanResult {
  valid: boolean
  formatted: string
  countryCode: string
  countryName: string
  checkDigits: string
  /** 长度是否符合该国规范 */
  lengthOk: boolean
  mod97Ok: boolean
  issues: string[]
}

/** IBAN 校验与格式化（每 4 字符空格分组展示） */
export function validateIban(input: string): IbanResult {
  const compact = input.replace(/\s+/g, '').toUpperCase()
  const issues: string[] = []
  const countryCode = compact.slice(0, 2)

  const spec = IBAN_LENGTHS[countryCode]
  const lengthOk = spec ? compact.length === spec.length : false
  const mod97Ok = (() => {
    if (compact.length < 5 || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(compact)) return false
    const rearranged = compact.slice(4) + compact.slice(0, 4)
    const numeric = [...rearranged]
      .map((ch) => (/[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch))
      .join('')
    // 大数 mod 97（分段取余）
    let rest = 0
    for (const digit of numeric) {
      rest = (rest * 10 + Number(digit)) % 97
    }
    return rest === 1
  })()

  if (!/^[A-Z]{2}/.test(compact)) issues.push(bridgeT('tools.ui.utils.iban.badCountryCode'))
  else if (!spec) issues.push(bridgeT('tools.ui.utils.iban.unknownCountry', { code: countryCode }))
  else if (!lengthOk) issues.push(bridgeT('tools.ui.utils.iban.lengthMismatch', {
    name: bridgeT(spec.hint), len: spec.length, actual: compact.length
  }))
  if (!mod97Ok) issues.push(bridgeT('tools.ui.utils.iban.mod97Fail'))

  const formatted = compact.replace(/(.{4})/g, '$1 ').trim()
  return {
    valid: issues.length === 0,
    formatted,
    countryCode,
    countryName: spec ? bridgeT(spec.hint) : bridgeT('tools.ui.utils.common.unknown'),
    checkDigits: compact.slice(2, 4),
    lengthOk,
    mod97Ok,
    issues
  }
}

// —— 电话号码解析（简化版：格式识别 + 中国号段运营商；非 libphonenumber 全量）—— //

export interface PhoneResult {
  /** E.164（+国家码.号码） */
  e164: string
  countryCallingCode: string
  countryName: string
  nationalNumber: string
  carrier: string
  formattedNational: string
  possible: boolean
  issues: string[]
}

const CALLING_CODES: { code: string; name: string; length: number }[] = [
  { code: '86', name: 'tools.ui.utils.phone.country.86', length: 11 },
  { code: '852', name: 'tools.ui.utils.phone.country.852', length: 8 },
  { code: '853', name: 'tools.ui.utils.phone.country.853', length: 8 },
  { code: '886', name: 'tools.ui.utils.phone.country.886', length: 9 },
  { code: '1', name: 'tools.ui.utils.phone.country.1', length: 10 },
  { code: '44', name: 'tools.ui.utils.phone.country.44', length: 10 },
  { code: '81', name: 'tools.ui.utils.phone.country.81', length: 10 },
  { code: '82', name: 'tools.ui.utils.phone.country.82', length: 10 },
  { code: '49', name: 'tools.ui.utils.phone.country.49', length: 10 },
  { code: '33', name: 'tools.ui.utils.phone.country.33', length: 9 },
  { code: '61', name: 'tools.ui.utils.phone.country.61', length: 9 },
  { code: '65', name: 'tools.ui.utils.phone.country.65', length: 8 },
  { code: '60', name: 'tools.ui.utils.phone.country.60', length: 9 },
  { code: '66', name: 'tools.ui.utils.phone.country.66', length: 9 },
  { code: '91', name: 'tools.ui.utils.phone.country.91', length: 10 },
  { code: '7', name: 'tools.ui.utils.phone.country.7', length: 10 }
]

/** 中国号段 → 运营商（传统号段近似；携号转网后仅作参考） */
function chineseCarrier(national: string): string {
  if (!/^1\d{10}$/.test(national)) return ''
  if (/^1(3[4-9]|5[0-2]|8[2-4]|9[5-9])/.test(national)) return bridgeT('tools.ui.utils.phone.carrierMobile')
  if (/^1(3[0-2]|4[5-9]|5[5-6]|7[3-6]|8[5-6]|9[1-4]|6[6-7])/.test(national)) return bridgeT('tools.ui.utils.phone.carrierUnicom')
  if (/^1(33|49|53|7[0-2]|8[01]|9[0])/.test(national)) return bridgeT('tools.ui.utils.phone.carrierTelecom')
  return bridgeT('tools.ui.utils.phone.carrierUnknown')
}

export function parsePhone(input: string): PhoneResult {
  const digits = input.replace(/[^\d+]/g, '')
  const issues: string[] = []
  let rest = digits
  let countryCallingCode = '86'
  let countryName = bridgeT('tools.ui.utils.phone.defaultCountry')

  if (digits.startsWith('+')) {
    rest = digits.slice(1)
    const matched = CALLING_CODES.find((c) => rest.startsWith(c.code))
    if (!matched) {
      issues.push(bridgeT('tools.ui.utils.phone.unknownCode'))
    } else {
      countryCallingCode = matched.code
      countryName = bridgeT(matched.name)
      rest = rest.slice(matched.code.length)
    }
  } else if (digits.startsWith('00')) {
    rest = digits.slice(2)
    const matched = CALLING_CODES.find((c) => rest.startsWith(c.code))
    if (matched) {
      countryCallingCode = matched.code
      countryName = bridgeT(matched.name)
      rest = rest.slice(matched.code.length)
    }
  }

  const nationalNumber = rest
  const spec = CALLING_CODES.find((c) => c.code === countryCallingCode)
  const possible = /^0*[1-9]\d{5,12}$/.test(nationalNumber) && (!spec || nationalNumber.length === spec.length)
  if (!possible) issues.push(spec
    ? bridgeT('tools.ui.utils.phone.lengthMismatch', { name: countryName, len: spec.length, actual: nationalNumber.length })
    : bridgeT('tools.ui.utils.phone.suspiciousLength'))

  const formattedNational = countryCallingCode === '86' && nationalNumber.length === 11
    ? `${nationalNumber.slice(0, 3)} ${nationalNumber.slice(3, 7)} ${nationalNumber.slice(7)}`
    : nationalNumber.replace(/(\d{3})(?=\d)/g, '$1 ').trim()

  return {
    e164: `+${countryCallingCode} ${nationalNumber}`,
    countryCallingCode: `+${countryCallingCode}`,
    countryName,
    nationalNumber,
    carrier: countryCallingCode === '86' ? chineseCarrier(nationalNumber) : '',
    formattedNational,
    possible,
    issues
  }
}

// —— MAC OUI 厂商查询（精选常见前缀；完整库见 IEEE 官方数据）—— //

const OUI_TABLE: Record<string, string> = {
  '00:00:0C': 'Cisco Systems, Inc',
  '00:1A:A1': 'Cisco Systems, Inc',
  '00:23:04': 'Cisco Systems, Inc',
  '00:50:56': 'VMware, Inc',
  '00:0C:29': 'VMware, Inc',
  '00:05:69': 'VMware, Inc',
  '00:1C:14': 'VMware, Inc',
  '00:1B:21': 'Intel Corporate',
  '00:1D:E0': 'Intel Corporate',
  '3C:97:0E': 'Intel Corporate',
  'A4:34:D9': 'Intel Corporate',
  '00:03:93': 'Apple, Inc',
  '00:05:02': 'Apple, Inc',
  'AC:DE:48': 'Apple, Inc',
  'F0:18:98': 'Apple, Inc',
  '14:99:E2': 'Apple, Inc',
  '28:6A:BA': 'Apple, Inc',
  '3C:15:C2': 'Apple, Inc',
  'A4:5E:60': 'Apple, Inc',
  'D8:96:95': 'Apple, Inc',
  '00:23:CD': 'Dell Inc.',
  'F8:DB:88': 'Dell Inc.',
  '18:03:73': 'Dell Inc.',
  '00:1E:C9': 'Dell Inc.',
  '00:0D:87': 'Quanta Computer|oemQuanta',
  '00:24:E8': 'Quanta Computer|oemQuanta',
  '54:BF:64': 'Quanta Computer|oemQuanta',
  '00:0B:97': 'Foxconn / Hon Hai|oemFoxconn',
  '4C:CC:6A': 'Foxconn / Hon Hai|oemFoxconn',
  '8C:16:45': 'Foxconn / Hon Hai|oemFoxconn',
  '00:1F:1F': 'HUAWEI TECHNOLOGIES CO.,LTD',
  '28:6E:D4': 'Huawei Device Co., Ltd.',
  '54:25:EA': 'Huawei Device Co., Ltd.',
  '78:1D:BA': 'Huawei Device Co., Ltd.',
  '84:46:FE': 'Huawei Device Co., Ltd.',
  'C8:64:C7': 'Huawei Device Co., Ltd.',
  '00:09:5B': 'Xiaomi Communications Ltd',
  '64:09:80': 'Xiaomi Communications Ltd',
  '8C:BE:BE': 'Xiaomi Communications Ltd',
  '98:FA:E3': 'Xiaomi Communications Ltd',
  'F8:A4:5F': 'Xiaomi Communications Ltd',
  '28:6C:07': 'TP-Link Systems Inc.',
  '50:C7:BF': 'TP-Link Systems Inc.',
  'A4:2B:B0': 'TP-Link Systems Inc.',
  'D8:07:B6': 'TP-Link Systems Inc.',
  '14:CC:20': 'TP-Link Systems Inc.',
  'C8:3A:35': 'TP-Link Systems Inc.',
  '00:1D:7E': 'ASUSTek COMPUTER INC.',
  '08:60:6E': 'ASUSTek COMPUTER INC.',
  '2C:4D:54': 'ASUSTek COMPUTER INC.',
  '2C:56:DC': 'ASUSTek COMPUTER INC.',
  '04:D4:C4': 'ASUSTek COMPUTER INC.',
  'F4:6D:04': 'ASUSTek COMPUTER INC.',
  '00:24:1D': 'ASUSTek COMPUTER INC.',
  'B0:6E:BF': 'ASUSTek COMPUTER INC.'
}

export interface MacLookupResult {
  oui: string
  vendor: string | null
  note: string
}

/** MAC → OUI 厂商（表为常见前缀精选，非 IEEE 全量） */
export function lookupMacVendor(mac: string): MacLookupResult {
  const parts = mac.trim().split(/[-:\s]+/).filter(Boolean)
  if (parts.length < 3) throw new Error(bridgeT('tools.ui.utils.mac.tooShort'))
  const bytes = parts.map((p) => Number.parseInt(p, 16))
  if (bytes.slice(0, 3).some((b) => !Number.isInteger(b) || b < 0 || b > 255)) {
    throw new Error(bridgeT('tools.ui.utils.mac.badHexSegment'))
  }
  const oui = bytes.slice(0, 3).map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(':')
  const rawVendor = OUI_TABLE[oui] ?? null
  // OUI 表内英文厂商名后的 |oemXxx 标记表示「（代工）」后缀，运行时按当前语言翻译
  const vendor = rawVendor
    ? rawVendor.includes('|')
      ? `${rawVendor.split('|')[0]}（${bridgeT(`tools.ui.utils.mac.${rawVendor.split('|')[1]}`)}）`
      : rawVendor
    : null
  return {
    oui,
    vendor,
    note: vendor
      ? bridgeT('tools.ui.utils.mac.tableNote')
      : bridgeT('tools.ui.utils.mac.notFound')
  }
}
