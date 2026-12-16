// 文本与编码转换内核（W2 base64/url/roman/base/list 工具共用，纯函数）
import { bridgeT } from '@pkg/utils'
import { base64ToBytes, bytesToBase64 } from './binary'

// —— Base64（Unicode 安全：字节循环内核收敛于 utils/binary.ts）——

export function base64Encode(input: string): string {
  return bytesToBase64(new TextEncoder().encode(input))
}

export function base64Decode(input: string): string {
  return new TextDecoder().decode(base64ToBytes(input.trim()))
}

// —— URL 编解码（组件级编码，空格转 %20）——

export const urlEncode = (input: string): string => encodeURIComponent(input)
export const urlDecode = (input: string): string => decodeURIComponent(input)

// —— 罗马数字（1~3999）——

const ROMAN_VALUES: [number, string][] = [
  [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
  [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
  [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
]

export function numberToRoman(num: number): string {
  if (!Number.isInteger(num) || num < 1 || num > 3999) {
    throw new Error(bridgeT('tools.ui.utils.text.intRange'))
  }
  let rest = num
  let result = ''
  for (const [value, symbol] of ROMAN_VALUES) {
    while (rest >= value) {
      result += symbol
      rest -= value
    }
  }
  return result
}

export function romanToNumber(roman: string): number {
  const normalized = roman.trim().toUpperCase()
  if (!/^[MDCLXVI]+$/.test(normalized)) throw new Error(bridgeT('tools.ui.utils.text.badRoman'))
  let i = 0
  let result = 0
  for (const [value, symbol] of ROMAN_VALUES) {
    while (normalized.startsWith(symbol, i)) {
      result += value
      i += symbol.length
    }
  }
  // 严格校验：往返一致才认可（防 IIII/IM 这类畸形输入静默给出错值）
  if (i !== normalized.length || numberToRoman(result) !== normalized) {
    throw new Error(bridgeT('tools.ui.utils.text.badRoman'))
  }
  return result
}

// —— 进制转换（2~36）——

export function convertBase(input: string, fromRadix: number, toRadix: number): string {
  const radixValid = (r: number) => Number.isInteger(r) && r >= 2 && r <= 36
  if (!radixValid(fromRadix) || !radixValid(toRadix)) throw new Error(bridgeT('tools.ui.utils.text.radixRange'))
  const normalized = input.trim().toLowerCase().replace(/^0[xbo]/, '')
  if (!normalized || !normalized.startsWith('-') && /[+-]/.test(normalized)) {
    throw new Error(bridgeT('tools.ui.utils.text.badNum'))
  }
  // parseInt 宽松截断（'123abc'→123、'7.5'→7，且从不抛错）：结果序列化回原进制比对，
  // 不一致即拒绝（防静默错值；比对前剥前导零/负零，先例 romanToNumber 往返校验）
  const num = Number.parseInt(normalized, fromRadix)
  if (!Number.isFinite(num)) throw new Error(bridgeT('tools.ui.utils.text.badRadixNumber', { r: fromRadix }))
  const canonical = normalized.replace(/^(-?)0+(?=\d)/, '$1').replace(/^-0$/, '0')
  if (num.toString(fromRadix) !== canonical) throw new Error(bridgeT('tools.ui.utils.text.badRadixNumber', { r: fromRadix }))
  return num.toString(toRadix).toUpperCase()
}

/** 常用进制一键输出（2/8/10/16） */
export function commonBases(input: string, fromRadix: number): { label: string; value: string }[] {
  return [2, 8, 10, 16].map((r) => ({ label: bridgeT('tools.ui.utils.base.radixN', { r }), value: convertBase(input, fromRadix, r) }))
}

// —— 列表行处理（list-converter）——

export interface ListTransformOptions {
  trim: boolean
  removeEmpty: boolean
  dedupe: boolean
  sort: 'none' | 'asc' | 'desc' | 'length-asc' | 'length-desc'
  caseTransform: 'none' | 'lower' | 'upper'
  prefix: string
  suffix: string
  separator: string
}

export const DEFAULT_LIST_OPTIONS: ListTransformOptions = {
  trim: true,
  removeEmpty: true,
  dedupe: false,
  sort: 'none',
  caseTransform: 'none',
  prefix: '',
  suffix: '',
  separator: '\n'
}

export function transformList(input: string, options: ListTransformOptions): string {
  let lines = input.split(/\r?\n/)
  if (options.trim) lines = lines.map((l) => l.trim())
  if (options.removeEmpty) lines = lines.filter((l) => l !== '')
  if (options.caseTransform === 'lower') lines = lines.map((l) => l.toLowerCase())
  if (options.caseTransform === 'upper') lines = lines.map((l) => l.toUpperCase())
  if (options.dedupe) lines = [...new Set(lines)]
  switch (options.sort) {
    case 'asc': lines = [...lines].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN')); break
    case 'desc': lines = [...lines].sort((a, b) => b.localeCompare(a, 'zh-Hans-CN')); break
    case 'length-asc': lines = [...lines].sort((a, b) => a.length - b.length); break
    case 'length-desc': lines = [...lines].sort((a, b) => b.length - a.length); break
    default: break
  }
  if (options.prefix || options.suffix) lines = lines.map((l) => `${options.prefix}${l}${options.suffix}`)
  return lines.join(options.separator)
}

// —— 大小写/命名风格转换（W3 case-converter）—— //

export type CaseMode = 'upper' | 'lower' | 'camel' | 'pascal' | 'snake' | 'kebab' | 'constant' | 'title'

/** 任意命名风格 → 词元数组（按空格/_-与驼峰边界切分） */
function toWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
}

export function convertCase(input: string, mode: CaseMode): string {
  const words = toWords(input)
  switch (mode) {
    case 'upper': return input.toUpperCase()
    case 'lower': return input.toLowerCase()
    case 'camel':
      return words
        .map((w, i) => (i === 0 ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
        .join('')
    case 'pascal':
      return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')
    case 'snake':
      return words.map((w) => w.toLowerCase()).join('_')
    case 'kebab':
      return words.map((w) => w.toLowerCase()).join('-')
    case 'constant':
      return words.map((w) => w.toUpperCase()).join('_')
    case 'title':
      return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ')
    default: return input
  }
}

export const CASE_MODES: { value: CaseMode; labelKey: string }[] = [
  { value: 'upper', labelKey: 'tools.ui.utils.case.upper' },
  { value: 'lower', labelKey: 'tools.ui.utils.case.lower' },
  { value: 'camel', labelKey: 'tools.ui.utils.case.camel' },
  { value: 'pascal', labelKey: 'tools.ui.utils.case.pascal' },
  { value: 'snake', labelKey: 'tools.ui.utils.case.snake' },
  { value: 'kebab', labelKey: 'tools.ui.utils.case.kebab' },
  { value: 'constant', labelKey: 'tools.ui.utils.case.constant' },
  { value: 'title', labelKey: 'tools.ui.utils.case.title' }
]

// —— 文本 ↔ 二进制（UTF-8 字节流，8 位组空格分隔）—— //

export function textToBinary(input: string): string {
  return [...new TextEncoder().encode(input)].map((b) => b.toString(2).padStart(8, '0')).join(' ')
}

export function binaryToText(input: string): string {
  const groups = input.trim().split(/\s+/).filter(Boolean)
  const bytes = new Uint8Array(groups.length)
  for (let i = 0; i < groups.length; i += 1) {
    if (!/^[01]{1,8}$/.test(groups[i])) throw new Error(bridgeT('tools.ui.utils.text.badBinGroup', { g: groups[i] }))
    bytes[i] = Number.parseInt(groups[i], 2)
  }
  return new TextDecoder().decode(bytes)
}

// —— 文本 ↔ Unicode 转义（\uXXXX）—— //

export function textToUnicodeEscape(input: string): string {
  return [...input].map((ch) => `\\u${ch.codePointAt(0)?.toString(16).padStart(4, '0')}`).join('')
}

export function unicodeEscapeToText(input: string): string {
  return input.replace(/\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g, (_, braced, plain) => {
    const code = Number.parseInt(braced ?? plain, 16)
    return String.fromCodePoint(code)
  })
}

// —— NATO 音标字母 —— //

const NATO_ALPHABET: Record<string, string> = {
  a: 'Alfa', b: 'Bravo', c: 'Charlie', d: 'Delta', e: 'Echo', f: 'Foxtrot', g: 'Golf',
  h: 'Hotel', i: 'India', j: 'Juliett', k: 'Kilo', l: 'Lima', m: 'Mike', n: 'November',
  o: 'Oscar', p: 'Papa', q: 'Quebec', r: 'Romeo', s: 'Sierra', t: 'Tango', u: 'Uniform',
  v: 'Victor', w: 'Whiskey', x: 'X-ray', y: 'Yankee', z: 'Zulu',
  '0': 'Zero', '1': 'One', '2': 'Two', '3': 'Three', '4': 'Four',
  '5': 'Five', '6': 'Six', '7': 'Seven', '8': 'Eight', '9': 'Nine'
}

export function textToNato(input: string): string {
  return [...input.toLowerCase()].map((ch) => NATO_ALPHABET[ch] ?? ch).join(' ')
}

// —— 单词缩写（numeronym：internationalization → i18n）—— //

export function toNumeronym(word: string): string {
  const w = word.trim()
  if (w.length <= 2) return w
  return `${w[0]}${w.length - 2}${w[w.length - 1]}`
}

// —— 零宽字符混淆 —— //

/** 每个可见字符间插入零宽空格（U+200B），肉眼不可见但可防简单爬取比对 */
export function obfuscateWithZeroWidth(input: string, everyNth = 1): string {
  const ZERO_WIDTH_SPACE = '​'
  return [...input].map((ch, i) => (i > 0 && i % everyNth === 0 ? ZERO_WIDTH_SPACE + ch : ch)).join('')
}

export function stripZeroWidth(input: string): string {
  return input.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
}

// —— Lorem ipsum —— //

const LOREM_WORDS = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ')

function randomWords(count: number): string[] {
  const out: string[] = []
  for (let i = 0; i < count; i += 1) {
    out.push(LOREM_WORDS[Math.floor(Math.random() * LOREM_WORDS.length)])
  }
  return out
}

export function generateLorem(paragraphs: number): string {
  const out: string[] = []
  for (let p = 0; p < paragraphs; p += 1) {
    const sentenceCount = 3 + Math.floor(Math.random() * 3)
    const sentences: string[] = []
    for (let s = 0; s < sentenceCount; s += 1) {
      const wordCount = 6 + Math.floor(Math.random() * 10)
      const words = randomWords(wordCount)
      sentences.push(words[0][0].toUpperCase() + words[0].slice(1) + ' ' + words.slice(1).join(' ') + '.')
    }
    out.push(sentences.join(' '))
  }
  return out.join('\n\n')
}

// —— 文本统计 —— //

export interface TextStatistics {
  characters: number
  /** 不含空白 */
  charactersNoSpaces: number
  /** CJK 字符数（中文习惯的「字数」） */
  cjkCharacters: number
  words: number
  lines: number
  paragraphs: number
  bytes: number
  sentences: number
}

export function analyzeText(input: string): TextStatistics {
  const cjk = (input.match(/[一-鿿㐀-䶿]/g) ?? []).length
  const latinWords = (input.match(/[a-zA-Z0-9']+/g) ?? []).length
  return {
    characters: [...input].length,
    charactersNoSpaces: input.replace(/\s/g, '').length,
    cjkCharacters: cjk,
    words: cjk + latinWords,
    lines: input === '' ? 0 : input.split(/\r?\n/).length,
    paragraphs: input.split(/\r?\n\s*\r?\n/).filter((p) => p.trim()).length,
    bytes: new TextEncoder().encode(input).length,
    sentences: (input.match(/[。！？.!?]+(\s|$)/g) ?? []).length
  }
}

/** 清洗选项（text-statistics 参考站同款） */
export function cleanText(input: string, options: { stripControl: boolean; stripSpaces: boolean; dedupeLines: boolean }): string {
  let text = input
  // 清洗对象即控制字符本身（功能语义），规则误报 → 行级豁免
  // eslint-disable-next-line no-control-regex
  if (options.stripControl) text = text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
  if (options.stripSpaces) text = text.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim()
  if (options.dedupeLines) text = [...new Set(text.split(/\r?\n/))].join('\n')
  return text
}

// —— HTML 实体转义/反转义（W3 html-entities）—— //

const NAMED_ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'",
  '&nbsp;': ' ', '&copy;': '©', '&reg;': '®', '&trade;': '™', '&hellip;': '…',
  '&mdash;': '—', '&ndash;': '–', '&lsquo;': '‘', '&rsquo;': '’',
  '&ldquo;': '“', '&rdquo;': '”', '&times;': '×', '&divide;': '÷', '&deg;': '°'
}

export function escapeHtmlEntities(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch] as string))
}

export function unescapeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&[a-zA-Z]+;/g, (entity) => NAMED_ENTITIES[entity] ?? entity)
}

// —— 邮箱整理（W3 email-normalizer）—— //

export interface EmailNormalizeOptions {
  toLowerCase: boolean
  dedupe: boolean
  sort: boolean
}

/** 每行邮箱规范化：去空白/引号、统一分隔符、可去重排序；返回有效与无效两组 */
export function normalizeEmails(input: string, options: EmailNormalizeOptions): { emails: string[]; invalid: string[] } {
  let lines = input
    .split(/[\n,，;；]+/)
    .map((l) => l.trim().replace(/^["'<[]|[">'\]]+$/g, ''))
    .filter(Boolean)
  if (options.toLowerCase) lines = lines.map((l) => l.toLowerCase())
  const valid: string[] = []
  const invalid: string[] = []
  const seen = new Set<string>()
  for (const line of lines) {
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(line)) {
      if (options.dedupe) {
        if (seen.has(line)) continue
        seen.add(line)
      }
      valid.push(line)
    } else {
      invalid.push(line)
    }
  }
  if (options.sort) valid.sort()
  return { emails: valid, invalid }
}

// —— 数据脱敏（W3 data-masker，正则打码纯函数）—— //

/** 手机号留前 3 后 4；身份证留前 3 后 4；邮箱 local 首字符+***；银行卡留后 4 */
export function maskSensitiveText(input: string, options: { phone: boolean; idCard: boolean; email: boolean; bankCard: boolean }): string {
  let text = input
  if (options.bankCard) {
    text = text.replace(/\b\d{12,19}\b/g, (card) => card.replace(/\d(?=\d{4})/g, '*'))
  }
  if (options.idCard) {
    text = text.replace(/\b\d{17}[\dXx]\b/g, (id) => id.slice(0, 3) + '*'.repeat(11) + id.slice(-4))
  }
  if (options.phone) {
    text = text.replace(/\b1[3-9]\d{9}\b/g, (phone) => phone.slice(0, 3) + '****' + phone.slice(-4))
  }
  if (options.email) {
    text = text.replace(/\b([^\s@])[^@\s]*@([^\s@]+)/g, (_, first: string, domain: string) => `${first}***@${domain}`)
  }
  return text
}

// —— SafeLink 还原（W3 safelink-decoder）—— //

/**
 * 还原跳转链接中的真实 URL：解析 url= 查询参数（Outlook SafeLink 等），
 * 支持多层 percent 编码；无 url= 参数时原样返回。
 */
export function decodeSafelink(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return ''
  return trimmed
    .split(/\s+/)
    .map((link) => {
      try {
        const url = new URL(link)
        const target = url.searchParams.get('url')
        if (!target) return link
        let decoded = target
        for (let depth = 0; depth < 3; depth += 1) {
          try {
            const next = decodeURIComponent(decoded)
            if (next === decoded) break
            decoded = next
          } catch {
            break
          }
        }
        return decoded
      } catch {
        return link
      }
    })
    .join('\n')
}
