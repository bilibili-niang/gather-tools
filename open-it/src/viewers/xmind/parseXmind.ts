/**
 * XMind 内容解析（XMind Zen/2020+：zip 内 content.json）
 * 节点树 = rootTopic 递归（title + children.attached）
 */

export interface XmindNode {
  title: string
  children: XmindNode[]
}

interface RawTopic {
  title?: string
  children?: { attached?: RawTopic[] }
}

/** 从 content.json 文本解析节点树；非法 JSON 显式报错（契约破坏不静默） */
export function parseXmindContent(jsonText: string): { title: string; root: XmindNode } {
  const parsed = JSON.parse(jsonText) as { rootTopic?: RawTopic } | RawTopic[]
  // XMind 工作簿可能含多 sheet（数组）；v1 切片取第一个 sheet
  const rootTopic = Array.isArray(parsed) ? (parsed[0]?.rootTopic ?? undefined) : parsed.rootTopic
  if (!rootTopic) throw new Error('content.json 中没有 rootTopic（可能为老版 XMind 8 的 content.xml 格式，暂不支持）')
  const convert = (t: RawTopic): XmindNode => ({
    title: t.title ?? '',
    children: (t.children?.attached ?? []).map(convert),
  })
  const root = convert(rootTopic)
  return { title: root.title, root }
}

/** 树 → 缩进行数组（渲染层直接消费；depth 控制缩进） */
export function flattenXmind(
  node: XmindNode,
  depth = 0,
  out: { title: string; depth: number }[] = [],
): { title: string; depth: number }[] {
  out.push({ title: node.title, depth })
  for (const c of node.children) flattenXmind(c, depth + 1, out)
  return out
}

/** 从 zip 字节中取 content.json 文本（fflate unzipSync 在调用方执行，这里只做提取） */
export function extractContentJson(files: Record<string, Uint8Array>): string {
  const entry = files['content.json'] ?? Object.entries(files).find(([k]) => k.endsWith('content.json'))?.[1]
  if (!entry) {
    throw new Error('包内没有 content.json（可能为老版 XMind 8 的 content.xml 格式，暂不支持）')
  }
  return new TextDecoder().decode(entry)
}
