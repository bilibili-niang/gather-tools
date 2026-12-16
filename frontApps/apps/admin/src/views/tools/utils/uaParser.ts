// UA 解析内核（W4 user-agent-parser）：手写常见浏览器/引擎/系统识别，纯函数
// 覆盖主流：Chrome/Edge/Firefox/Safari/Opera/移动端浏览器 与 Win/macOS/iOS/Android/Linux/鸿蒙

import { bridgeT } from '@pkg/utils'

export interface UaInfo {
  browser: string
  browserVersion: string
  engine: string
  engineVersion: string
  os: string
  osVersion: string
  // 运行期 bridgeT 翻译（桌面/手机/平板），故为 string；品牌浏览器名（QQ/UC/小米/华为）保留原文
  deviceType: string
  deviceModel: string
}

interface Rule {
  re: RegExp
  browser: string
  engine?: string
}

/** 顺序敏感：越靠前优先级越高（内核浏览器优先于壳） */
const BROWSER_RULES: Rule[] = [
  { re: /Edg(?:e|A|iOS)?\/([\d.]+)/, browser: 'Edge', engine: 'Blink' },
  { re: /OPR\/([\d.]+)|Opera[ /]([\d.]+)/, browser: 'Opera', engine: 'Blink' },
  { re: /SamsungBrowser\/([\d.]+)/, browser: 'Samsung Internet', engine: 'Blink' },
  { re: /MiuiBrowser\/([\d.]+)/, browser: '小米浏览器', engine: 'Blink' },
  { re: /HuaweiBrowser\/([\d.]+)/, browser: '华为浏览器', engine: 'Blink' },
  { re: /QQBrowser\/([\d.]+)/, browser: 'QQ 浏览器', engine: 'Blink' },
  { re: /UBrowser\/([\d.]+)|UCBrowser\/([\d.]+)/, browser: 'UC 浏览器', engine: 'Blink' },
  { re: /Firefox\/([\d.]+)/, browser: 'Firefox', engine: 'Gecko' },
  { re: /CriOS\/([\d.]+)/, browser: 'Chrome（iOS）', engine: 'WebKit' },
  { re: /FxiOS\/([\d.]+)/, browser: 'Firefox（iOS）', engine: 'WebKit' },
  { re: /Chrome\/([\d.]+)/, browser: 'Chrome', engine: 'Blink' },
  { re: /Version\/([\d.]+).*Safari/, browser: 'Safari', engine: 'WebKit' },
  { re: /MSIE ([\d.]+)|Trident.*rv:([\d.]+)/, browser: 'Internet Explorer', engine: 'Trident' }
]

const firstMatch = (ua: string, re: RegExp): string => {
  const m = ua.match(re)
  if (!m) return ''
  return m.slice(1).find(Boolean) ?? ''
}

export function parseUserAgent(ua: string): UaInfo {
  const trimmed = ua.trim()

  let browser = bridgeT('tools.ui.utils.ua.unknownBrowser')
  let browserVersion = ''
  let engine = ''
  for (const rule of BROWSER_RULES) {
    const version = firstMatch(trimmed, rule.re)
    if (version) {
      browser = rule.browser
      browserVersion = version
      engine = rule.engine ?? ''
      break
    }
  }

  // 引擎版本
  let engineVersion = ''
  if (engine === 'Blink' || engine === 'WebKit') {
    engineVersion = firstMatch(trimmed, /AppleWebKit\/([\d.]+)/)
    if (!engine) engine = 'WebKit'
  } else if (engine === 'Gecko') {
    engineVersion = firstMatch(trimmed, /Gecko\/([\d.]+)/) || firstMatch(trimmed, /rv:([\d.]+)/)
  }

  // 系统
  let os = bridgeT('tools.ui.utils.ua.unknownOs')
  let osVersion = ''
  if (/Windows NT ([\d.]+)/.test(trimmed)) {
    os = 'Windows'
    const nt = firstMatch(trimmed, /Windows NT ([\d.]+)/)
    const map: Record<string, string> = {
      '10.0': '10 / 11', '6.3': '8.1', '6.2': '8', '6.1': '7', '6.0': 'Vista', '5.1': 'XP'
    }
    osVersion = map[nt] ?? nt
  } else if (/iPhone OS ([\d_]+)/.test(trimmed)) {
    os = 'iOS'
    osVersion = firstMatch(trimmed, /iPhone OS ([\d_]+)/).replace(/_/g, '.')
  } else if (/CPU OS ([\d_]+)/.test(trimmed)) {
    os = 'iPadOS'
    osVersion = firstMatch(trimmed, /CPU OS ([\d_]+)/).replace(/_/g, '.')
  } else if (/Android ([\d.]+)/.test(trimmed)) {
    os = /HarmonyOS|HMOS/.test(trimmed) ? 'HarmonyOS' : 'Android'
    osVersion = firstMatch(trimmed, /(?:Android|HarmonyOS)[ /]([\d.]+)/)
  } else if (/Mac OS X ([\d_.]+)/.test(trimmed)) {
    os = 'macOS'
    osVersion = firstMatch(trimmed, /Mac OS X ([\d_.]+)/).replace(/_/g, '.')
  } else if (/Linux/.test(trimmed)) {
    os = 'Linux'
  } else if (/Macintosh/.test(trimmed)) {
    os = 'macOS'
  }

  // 设备类型与型号
  let deviceType: UaInfo['deviceType'] = bridgeT('tools.ui.utils.ua.desktop')
  let deviceModel = ''
  if (/iPad|Tablet|PlayBook|Silk/.test(trimmed) || (/Android/.test(trimmed) && !/Mobile/.test(trimmed))) {
    deviceType = bridgeT('tools.ui.utils.ua.tablet')
    deviceModel = firstMatch(trimmed, /(iPad[\d,]*)/)
  } else if (/Mobi|iPhone|Android.*Mobile|Windows Phone/.test(trimmed)) {
    deviceType = bridgeT('tools.ui.utils.ua.mobile')
    deviceModel = firstMatch(trimmed, /(iPhone[\d,]*)/) || firstMatch(trimmed, /(HMNOTE[^;)]*|Redmi[^;)]*|HUAWEI[^;)]*|Mi [\d]+[^;)]*)/i).trim()
  }

  return { browser, browserVersion, engine, engineVersion, os, osVersion, deviceType, deviceModel }
}
