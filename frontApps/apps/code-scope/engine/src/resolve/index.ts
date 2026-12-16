/**
 * B2 引用关系解析：符号表 → 引用图。
 * 静态建边（B2 §7.1 九形态）、动态引用三模式（§7.2）、路径解析优先级（§7.3）、
 * 桶文件 re-export 穿透（§8）。
 */
import { Node, Project, SyntaxKind } from 'ts-morph'
import type {
  CodeEdge,
  DynamicRef,
  EdgeDetail,
  EdgeKind,
  ExtractResult,
  ImportInfo,
} from '../types'

/** 试探扩展名顺序（B2 §7.3） */
const EXT_SUFFIXES = ['', '.ts', '.tsx', '.vue', '.js', '.jsx', '/index.ts', '/index.vue', '/index.js']

export interface ResolveProjectInput {
  /** 相对路径 → 源码内容与提取产物 */
  files: Map<string, { content: string; extract: ExtractResult }>
  /** 路径别名（A1 产出：tsconfig paths；'@' → 'src'） */
  aliases: Record<string, string>
}

export interface DynamicEvidence extends DynamicRef {
  /** 命中的目标（符号 id 或文件路径），无明确目标时不填 */
  targetId?: string
}

export interface ResolveOutput {
  edges: CodeEdge[]
  edgeDetails: EdgeDetail[]
  dynamicRefs: DynamicEvidence[]
  /** 外部依赖最小记录（B6 依赖健康消费，不建图边） */
  externalRefs: { specifier: string; from: string; kind: EdgeKind }[]
  /** 未解析引用计数（指向不存在文件/包外路径，B2 §8） */
  unresolved: number
}

const toPosix = (p: string) => p.split('\\').join('/')

export function buildEdges(input: ResolveProjectInput): ResolveOutput {
  const { files, aliases } = input
  const allFiles = files

  const edges: CodeEdge[] = []
  const edgeDetails: EdgeDetail[] = []
  const dynamicRefs: DynamicEvidence[] = []
  const externalRefs: { specifier: string; from: string; kind: EdgeKind }[] = []
  let unresolved = 0

  const addEdge = (from: string, to: string, kind: CodeEdge['kind'], detail?: EdgeDetail): void => {
    edges.push({ from, to, kind })
    if (detail) edgeDetails.push(detail)
  }

  // ---------- 模块说明符 → 项目内路径（B2 §7.3） ----------
  const aliasEntries = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length)

  const resolveSpecifier = (fromFile: string, specifier: string): string | null => {
    let base: string
    if (specifier.startsWith('.')) {
      const dir = toPosix(fromFile).split('/').slice(0, -1).join('/')
      base = path_posixJoin(dir, specifier)
    } else {
      const alias = aliasEntries.find(([key]) => specifier === key || specifier.startsWith(`${key}/`))
      if (alias) {
        base = path_posixJoin(alias[1], specifier.slice(alias[0].length).replace(/^\//, ''))
      } else {
        return null // 包名 → external
      }
    }
    for (const suffix of EXT_SUFFIXES) {
      const candidate = `${base}${suffix}`
      if (allFiles.has(candidate)) return candidate
    }
    return null
  }

  // ---------- re-export 转发表（B2 §8 桶文件穿透，memo 防环） ----------
  const namedReExport = new Map<string, Map<string, { file: string; name: string }>>()
  const starReExport = new Map<string, string[]>()
  for (const [file, { extract }] of files) {
    for (const imp of extract.imports ?? []) {
      if (imp.kind !== 're-export') continue
      const target = resolveSpecifier(file, imp.specifier)
      if (!target) continue
      if (imp.namespaceImport === '*') {
        const list = starReExport.get(file) ?? []
        list.push(target)
        starReExport.set(file, list)
        continue
      }
      for (const { name, alias } of imp.named) {
        const map = namedReExport.get(file) ?? new Map()
        map.set(alias, { file: target, name })
        namedReExport.set(file, map)
      }
    }
  }

  /** 符号在目标文件中的真实落点（穿透桶文件；B2 §8） */
  const resolveSymbolTarget = (startFile: string, name: string, visited = new Set<string>()): string | null => {
    const key = `${startFile}#${name}`
    if (visited.has(key)) return null
    visited.add(key)
    if (!allFiles.has(startFile)) return null
    const extract = files.get(startFile)?.extract
    if (extract?.symbols.some((s) => s.name === name)) return key
    // 具名转发
    const named = namedReExport.get(startFile)?.get(name)
    if (named) return resolveSymbolTarget(named.file, named.name, visited)
    // star 转发：任一 star 源有该符号即可
    for (const starFile of starReExport.get(startFile) ?? []) {
      const hit = resolveSymbolTarget(starFile, name, visited)
      if (hit) return hit
    }
    return null
  }

  // ---------- 静态建边（B2 §7.1） ----------
  const project = new Project({ useInMemoryFileSystem: true, skipAddingFilesFromTsConfig: true })
  for (const [file, { content }] of files) {
    project.createSourceFile(file, content, { overwrite: true })
  }

  const handleImport = (file: string, imp: ImportInfo): void => {
    if (imp.specifier === '<dynamic>') return // 变量动态 → 证据池（§7.2 扫描负责）
    const targetFile = resolveSpecifier(file, imp.specifier)
    if (!targetFile) {
      // 外部包名 → external 最小记录；项目内路径未命中 → 未解析
      if (imp.specifier.startsWith('.') || imp.specifier.startsWith('@/') || imp.specifier.startsWith('~/')) {
        unresolved += 1
      } else {
        externalRefs.push({ specifier: imp.specifier, from: file, kind: imp.kind === 're-export' ? 're-export' : 'import' })
      }
      return
    }

    const recordEdge = (to: string, kind: CodeEdge['kind']): void => {
      addEdge(file, to, kind, {
        from: file,
        to,
        kind: kind as EdgeKind,
        position: imp.position,
        lineText: imp.lineText,
      })
    }

    if (imp.sideEffect && imp.named.length === 0 && !imp.defaultImport && !imp.namespaceImport) {
      recordEdge(targetFile, imp.kind === 'dynamic' ? 'dynamic-import' : 'import')
      return
    }
    if (imp.namespaceImport) {
      recordEdge(targetFile, 'import') // B2 §7.1 N3：文件级边
      return
    }
    if (imp.defaultImport) {
      // 有 default 导出 → #default；否则降级文件级 + 未解析计数
      const hasDefault = files.get(targetFile)?.extract.symbols.some((s) => s.name === 'default')
      if (hasDefault) recordEdge(`${targetFile}#default`, 'import')
      else {
        recordEdge(targetFile, 'import')
        unresolved += 1
      }
    }
    for (const { name } of imp.named) {
      const target = resolveSymbolTarget(targetFile, name)
      if (target) {
        recordEdge(target, imp.kind === 're-export' ? 're-export' : 'import')
      } else {
        unresolved += 1
      }
    }
    if (!imp.defaultImport && imp.named.length === 0 && imp.namespaceImport === undefined) {
      recordEdge(targetFile, imp.kind === 'dynamic' ? 'dynamic-import' : 'import')
    }
  }

  for (const [file, { extract }] of files) {
    for (const imp of extract.imports ?? []) handleImport(file, imp)
  }

  // ---------- 动态引用三模式（B2 §7.2，限定位置扫描压误报） ----------
  // 本项目导出符号名集合（精确匹配用）
  const exportNames = new Map<string, string>() // name → 首个符号 id
  for (const [, { extract }] of files) {
    for (const s of extract.symbols) {
      if (s.isExported && !exportNames.has(s.name)) exportNames.set(s.name, s.id)
    }
  }

  const recordDynamic = (file: string, node: Node, targetId?: string): void => {
    dynamicRefs.push({
      filePath: file,
      position: { line: node.getStartLineNumber(), character: 0 },
      snippet: node.getText().slice(0, 200),
      targetId,
    })
  }

  // M1：对象属性字符串访问 `table['handlerA']` → 与导出名精确匹配
  for (const [file, { content }] of files) {
    const sf = project.getSourceFile(file) ?? project.createSourceFile(file, content, { overwrite: true })
    for (const access of sf.getDescendantsOfKind(SyntaxKind.ElementAccessExpression)) {
      const arg = access.getArgumentExpression()
      if (!arg) continue
      if (!Node.isStringLiteral(arg) && arg.getKind() !== SyntaxKind.NoSubstitutionTemplateLiteral) continue
      const text = Node.isStringLiteral(arg) ? arg.getLiteralText() : arg.getText().replace(/^`|`$/g, '')
      const targetId = exportNames.get(text)
      if (targetId) recordDynamic(file, access, targetId)
    }

    // M3：配置值字符串 `component: 'UserList'` → 与导出名精确匹配
    for (const prop of sf.getDescendantsOfKind(SyntaxKind.PropertyAssignment)) {
      const init = prop.getInitializer()
      if (!init || !Node.isStringLiteral(init)) continue
      const targetId = exportNames.get(init.getLiteralText())
      if (targetId) recordDynamic(file, prop, targetId)
    }
  }

  // M2：模板字符串路径 `import(`./pages/${name}`)` → 目录文件匹配
  for (const [file, { content }] of files) {
    const sf = project.getSourceFile(file) ?? project.createSourceFile(file, content, { overwrite: true })
    for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
      if (call.getExpression().getText() !== 'import') continue
      const arg = call.getArguments()[0]
      if (!arg || !Node.isTemplateExpression(arg)) continue
      const head = arg.getHead().getLiteralText()
      const tail = arg.getTemplateSpans().at(-1)?.getLiteral().getLiteralText() ?? ''
      // head 视为目录前缀（相对当前文件），tail 为文件后缀：前缀+任意名+后缀 都算命中
      const dir = toPosix(file).split('/').slice(0, -1).join('/')
      const prefixBase = head.replace(/^\.\//, '')
      const prefix = path_posixJoin(dir, prefixBase)
      for (const candidate of allFiles.keys()) {
        if (candidate.startsWith(prefix) && candidate.endsWith(tail) && candidate !== file) {
          addEdge(file, candidate, 'dynamic-import')
        }
      }
    }
  }

  return { edges, edgeDetails, dynamicRefs, externalRefs, unresolved }
}

/** POSIX join（引擎内路径一律 POSIX） */
function path_posixJoin(...parts: string[]): string {
  const joined = parts
    .filter((p) => p !== '' && p !== '.')
    .join('/')
    .replace(/\/{2,}/g, '/')
  const segments: string[] = []
  for (const seg of joined.split('/')) {
    if (seg === '..') segments.pop()
    else if (seg !== '.') segments.push(seg)
  }
  return segments.join('/')
}
