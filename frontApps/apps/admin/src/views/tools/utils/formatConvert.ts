// 结构化格式互转内核（W2 YAML/TOML/XML 家族共用，纯函数）
// 库选型：js-yaml（YAML）、smol-toml（TOML，同步 API）、fast-xml-parser（XML）
import { dump as yamlDump, load as yamlLoad } from 'js-yaml'
import { parse as tomlParse, stringify as tomlStringify } from 'smol-toml'
import { XMLParser, XMLBuilder } from 'fast-xml-parser'

const JSON_INDENT = 2

const parseJson = (raw: string): unknown => {
  const parsed: unknown = JSON.parse(raw)
  return parsed
}

const toJson = (value: unknown): string => JSON.stringify(value, null, JSON_INDENT)

/** 对象 → XML。根节点名固定 root（JSON 无根概念），属性/文本节点用 fast-xml-parser 默认前缀 */
const buildXml = (value: unknown): string => {
  const wrapped = { root: value }
  return new XMLBuilder({ format: true, indentBy: '  ', suppressEmptyNode: true }).build(wrapped)
}

export const jsonToYaml = (raw: string): string => yamlDump(parseJson(raw), { lineWidth: -1 })
export const yamlToJson = (raw: string): string => toJson(yamlLoad(raw))
export const jsonToToml = (raw: string): string => tomlStringify(parseJson(raw) as object)
export const tomlToJson = (raw: string): string => toJson(tomlParse(raw))
export const yamlToToml = (raw: string): string => tomlStringify(yamlLoad(raw) as object)
export const tomlToYaml = (raw: string): string => yamlDump(tomlParse(raw), { lineWidth: -1 })
export const xmlToJson = (raw: string): string => toJson(new XMLParser().parse(raw))
export const jsonToXml = (raw: string): string => buildXml(parseJson(raw))

// —— 格式化（W2 xml-formatter / yaml-prettify）：属性感知往返，保留 XML 属性 —— //

const XML_FORMAT_OPTS = {
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: true,
  indentBy: '  ',
  suppressEmptyNode: true
} as const

export const xmlFormat = (raw: string): string =>
  new XMLBuilder(XML_FORMAT_OPTS).build(new XMLParser(XML_FORMAT_OPTS).parse(raw))

export const yamlFormat = (raw: string): string => yamlDump(yamlLoad(raw), { indent: 2, lineWidth: -1 })

/** 格式化器注册表：slug → 转换函数（页面按 key 取用） */
export const FORMAT_ADAPTERS: Record<string, (raw: string) => string> = {
  'yaml-to-json-converter': yamlToJson,
  'json-to-yaml-converter': jsonToYaml,
  'toml-to-json': tomlToJson,
  'json-to-toml': jsonToToml,
  'yaml-to-toml': yamlToToml,
  'toml-to-yaml': tomlToYaml,
  'xml-to-json': xmlToJson,
  'json-to-xml': jsonToXml,
  'xml-formatter': xmlFormat,
  'yaml-prettify': yamlFormat
}
