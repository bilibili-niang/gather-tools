/**
 * B1 符号提取：源码文本 → 符号表 + import 信息（B2 消费）。
 * 规则表逐条对应 B1 §7；Vue SFC 经 @vue/compiler-sfc 拆解后走 ts-morph。
 * API 面为 ts-morph 28（getName/getAliasNode/SyntaxKind 枚举/getPreEmitDiagnostics）。
 */
import { createHash } from 'node:crypto'
import { Node, Project, SyntaxKind, ts, type SourceFile as TsSourceFile } from 'ts-morph'
import { parse as parseSfc } from '@vue/compiler-sfc'
import type { ExtractedSymbol, ExtractResult, ImportInfo } from '../types'

/** B1 §7：script setup 编译宏（不建符号） */
const SETUP_MACROS = new Set([
  'defineProps',
  'defineEmits',
  'defineExpose',
  'defineOptions',
  'defineSlots',
  'withDefaults',
])

const hashContent = (content: string) =>
  createHash('sha256').update(content).digest('hex').slice(0, 16)

const isVue = (filePath: string) => filePath.endsWith('.vue')
const isDts = (filePath: string) => filePath.endsWith('.d.ts')

const IDENT_RE = /[A-Za-z_$][\w$]*/g
const JS_KEYWORDS = new Set([
  'true', 'false', 'null', 'undefined', 'this', 'if', 'else', 'for', 'of', 'in', 'return',
  'const', 'let', 'var', 'function', 'typeof', 'new', 'class', 'import', 'from', 'as',
])

function extractIdentifiers(expression: string): string[] {
  const found = expression.match(IDENT_RE) ?? []
  return found.filter((id) => !JS_KEYWORDS.has(id))
}

let project: Project | null = null
function getProject(): Project {
  project ??= new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
    // 引擎只做本文件语法/结构提取；noResolve 关闭跨文件语义检查
    //（否则单例 program 里其他文件的旧内容会污染诊断，B1 §8 只关心语法错误）
    skipFileDependencyResolution: true,
    compilerOptions: { noResolve: true, skipLibCheck: true, skipDefaultLibCheck: true },
  })
  return project
}

/** 该行源码快照（B2 §6：D3 直接渲染，≤200 截断） */
function lineTextOf(sf: TsSourceFile, node: Node): string {
  const line = node.getStartLineNumber()
  const text = sf.getText().split('\n')[line - 1] ?? ''
  return text.trim().slice(0, 200)
}

/** 从 import/export 声明收集 B2 所需的引用信息（B1 顺带产出，避免二次解析） */
function collectImports(sf: TsSourceFile): ImportInfo[] {
  const infos: ImportInfo[] = []

  for (const decl of sf.getImportDeclarations()) {
    const first = decl.getNamedImports()[0]
    infos.push({
      kind: 'import',
      specifier: decl.getModuleSpecifierValue(),
      named: decl.getNamedImports().map((n) => ({
        name: n.getName(),
        alias: n.getAliasNode()?.getText() ?? n.getName(),
      })),
      defaultImport: decl.getDefaultImport()?.getText(),
      namespaceImport: decl.getNamespaceImport()?.getText(),
      sideEffect:
        decl.getNamedImports().length === 0 && !decl.getDefaultImport() && !decl.getNamespaceImport(),
      typeOnly: decl.isTypeOnly(),
      position: { line: decl.getStartLineNumber(), character: 0 },
      lineText: lineTextOf(sf, first ?? decl),
    })
  }

  for (const decl of sf.getExportDeclarations()) {
    const specifier = decl.getModuleSpecifierValue()
    if (!specifier) continue // 纯本地 export { a as b }，非 re-export
    infos.push({
      kind: 're-export',
      specifier,
      named: decl.getNamedExports().map((n) => ({
        name: n.getName(),
        alias: n.getAliasNode()?.getText() ?? n.getName(),
      })),
      namespaceImport: decl.isNamespaceExport() ? '*' : undefined,
      sideEffect: false,
      typeOnly: decl.isTypeOnly(),
      position: { line: decl.getStartLineNumber(), character: 0 },
      lineText: lineTextOf(sf, decl),
    })
  }

  // CommonJS require 解构：const { a, b: c } = require('./m')（N7）
  for (const vd of sf.getVariableDeclarations()) {
    const init = vd.getInitializer()
    if (!init || !Node.isCallExpression(init)) continue
    if (init.getExpression().getText() !== 'require') continue
    const arg = init.getArguments()[0]
    if (!arg || !Node.isStringLiteral(arg)) continue
    const binding = vd.getNameNode()
    const named =
      Node.isObjectBindingPattern(binding)
        ? binding.getElements().map((el) => ({
            name: el.getPropertyNameNode()?.getText() ?? el.getNameNode().getText(),
            alias: el.getNameNode().getText(),
          }))
        : []
    infos.push({
      kind: 'require',
      specifier: arg.getLiteralText(),
      named,
      defaultImport: Node.isIdentifier(binding) ? binding.getText() : undefined,
      sideEffect: named.length === 0 && !Node.isIdentifier(binding),
      typeOnly: false,
      position: { line: vd.getStartLineNumber(), character: 0 },
      lineText: vd.getText().slice(0, 200),
    })
  }

  // CommonJS require + 动态 import（字面量可解析，变量记 <dynamic>）
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = call.getExpression().getText()
    if (expr !== 'require' && expr !== 'import') continue
    // require 解构/赋值已在 VariableDeclaration 收集，这里只记裸调用
    if (expr === 'require' && Node.isVariableDeclaration(call.getParent())) continue
    const arg = call.getArguments()[0]
    if (!arg) continue
    const isLiteral =
      Node.isStringLiteral(arg) || arg.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral
    const specifier = isLiteral
      ? (arg as unknown as { getLiteralText: () => string }).getLiteralText()
      : '<dynamic>'
    infos.push({
      kind: expr === 'import' ? 'dynamic' : 'require',
      specifier,
      named: [],
      sideEffect: true,
      typeOnly: false,
      position: { line: call.getStartLineNumber(), character: 0 },
      lineText: call.getText().slice(0, 200),
    })
  }

  return infos
}

/** 顶层声明收集（含解构逐名；B1 §7 R2b） */
function collectSymbols(sf: TsSourceFile, filePath: string): ExtractedSymbol[] {
  const byName = new Map<string, ExtractedSymbol>()
  const push = (s: ExtractedSymbol) => {
    // B1 §7 R12：同名合并（重载/声明合并），line 取首处
    const existed = byName.get(s.name)
    if (!existed) {
      byName.set(s.name, s)
      return
    }
    byName.set(s.name, {
      ...existed,
      isExported: s.isExported || existed.isExported,
      line: Math.min(s.line, existed.line),
    })
  }

  const namesOf = (decl: NameableDecl): string[] => {
    const node = decl.getNameNode()
    if (Node.isArrayBindingPattern(node) || Node.isObjectBindingPattern(node)) {
      // B1 §7 R2b：数组/对象绑定模式逐名提取
      const out: string[] = []
      for (const el of node.getElements()) {
        if (Node.isBindingElement(el)) out.push(el.getNameNode().getText())
      }
      return out
    }
    return [node.getText()]
  }

  // 宽松结构签名：ts-morph 各 declaration 的 getNameNode 联合类型过窄，结构化约束即可
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- ts-morph 各 declaration 的 getNameNode 联合类型过窄
  interface NameableDecl {
    getNameNode(): any
    getStartLineNumber(): number
    getOverloads?: () => { getStartLineNumber(): number }[]
  }

  const record = (decl: NameableDecl, kind: ExtractedSymbol['kind']): void => {
    // B1 §7 R12：重载签名吸附在实现节点上，line 取全部签名中的首处
    const overloadLines = (decl.getOverloads?.() ?? []).map((o) => o.getStartLineNumber())
    const firstLine = overloadLines.length
      ? Math.min(decl.getStartLineNumber(), ...overloadLines)
      : decl.getStartLineNumber()
    for (const name of namesOf(decl)) {
      push({ id: `${filePath}#${name}`, name, kind, line: firstLine, isExported: false })
    }
  }

  for (const fn of sf.getFunctions()) record(fn, 'function')
  for (const cls of sf.getClasses()) record(cls, 'class')
  for (const t of sf.getTypeAliases()) record(t, 'type')
  for (const i of sf.getInterfaces()) record(i, 'type')
  for (const e of sf.getEnums()) record(e, 'type')
  for (const m of sf.getModules()) record(m, 'namespace')
  for (const vs of sf.getVariableStatements()) {
    for (const d of vs.getDeclarations()) record(d, 'const')
  }

  const markExported = (name: string): void => {
    const target = byName.get(name)
    if (target) target.isExported = true
  }

  // export 修饰的声明（export function/class/const/type…）
  for (const fn of sf.getFunctions()) if (fn.isExported()) markExported(fn.getName() ?? '')
  for (const cls of sf.getClasses()) if (cls.isExported()) markExported(cls.getName() ?? '')
  for (const t of sf.getTypeAliases()) if (t.isExported()) markExported(t.getName() ?? '')
  for (const i of sf.getInterfaces()) if (i.isExported()) markExported(i.getName() ?? '')
  for (const e of sf.getEnums()) if (e.isExported()) markExported(e.getName() ?? '')
  for (const vs of sf.getVariableStatements()) {
    if (vs.isExported()) {
      for (const d of vs.getDeclarations()) {
        for (const name of namesOf(d)) markExported(name)
      }
    }
  }

  // export default class/function（具名声明）→ 产 'default' 符号（B1 §7 R3）
  for (const cls of sf.getClasses()) {
    if (cls.isDefaultExport()) {
      push({ id: `${filePath}#default`, name: 'default', kind: 'default', line: cls.getStartLineNumber(), isExported: true })
    }
  }
  for (const fn of sf.getFunctions()) {
    if (fn.isDefaultExport()) {
      push({ id: `${filePath}#default`, name: 'default', kind: 'default', line: fn.getStartLineNumber(), isExported: true })
    }
  }
  // export default <表达式/匿名> → ExportAssignment
  for (const assign of sf.getExportAssignments()) {
    push({ id: `${filePath}#default`, name: 'default', kind: 'default', line: assign.getStartLineNumber(), isExported: true })
  }

  // 本地 export { a as b }（B1 §7 R5）：本地名提升导出，对外别名回填 exportAliases
  for (const decl of sf.getExportDeclarations()) {
    if (decl.isNamespaceExport() || decl.getModuleSpecifierValue()) continue
    for (const n of decl.getNamedExports()) {
      markExported(n.getName())
    }
  }

  return [...byName.values()]
}

/** 导出别名表（B1 §7 R5）：对外名 → 本地名 */
function collectExportAliases(sf: TsSourceFile): Record<string, string> {
  const aliases: Record<string, string> = {}
  for (const decl of sf.getExportDeclarations()) {
    if (decl.isNamespaceExport() || decl.getModuleSpecifierValue()) continue
    for (const n of decl.getNamedExports()) {
      const alias = n.getAliasNode()?.getText()
      if (alias) aliases[alias] = n.getName()
    }
  }
  return aliases
}

/** 语法错误检测（B1 §8）：ts.createSourceFile 纯解析诊断——不做类型检查、
 * 不入 program（getPreEmitDiagnostics 会触发完整语义检查且大文件可致深递归崩溃）。 */
function syntaxErrorOf(content: string, originalPath: string): string | undefined {
  // 诊断文件名沿用原扩展名（.tsx 的 JSX 须按 TSX 解析，否则 '>' expected 误报）
  const ext = originalPath.endsWith('.tsx') ? '.tsx' : originalPath.endsWith('.vue') ? '.ts' : originalPath.slice(originalPath.lastIndexOf('.')) || '.ts'
  const sf = ts.createSourceFile(`__diag${ext}`, content, { languageVersion: ts.ScriptTarget.Latest }, true)
  const diags = (sf as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []
  if (diags.length === 0) return undefined
  return diags
    .slice(0, 5)
    .map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' '))
    .join('; ')
    .slice(0, 200)
}

export function extractFromContent(filePath: string, content: string): ExtractResult {
  const hash = hashContent(content)
  const base: ExtractResult = { filePath, hash, symbols: [] }

  if (isVue(filePath)) return extractVue(filePath, content, hash)

  const project = getProject()
  let sf: TsSourceFile
  try {
    sf = project.createSourceFile(filePath, content, { overwrite: true })
  } catch (e) {
    return { ...base, parseError: String(e) }
  }

  const parseError = syntaxErrorOf(content, filePath)
  if (parseError) return { ...base, parseError }

  return {
    ...base,
    ambient: isDts(filePath),
    symbols: collectSymbols(sf, filePath),
    imports: collectImports(sf),
    exportAliases: collectExportAliases(sf),
  }
}

function extractVue(filePath: string, content: string, hash: string): ExtractResult {
  const base: ExtractResult = { filePath, hash, symbols: [] }
  let descriptor
  try {
    descriptor = parseSfc(content, { filename: filePath }).descriptor
  } catch (e) {
    return { ...base, parseError: String(e) }
  }

  const script = descriptor.script
  const scriptSetup = descriptor.scriptSetup
  if (!script && !scriptSetup) {
    // B1 §8：纯模板组件
    return { ...base, sfcTemplateOnly: true }
  }

  // 模板标识符收集（tag 名 + 动态属性/插值表达式标识符）
  const templateIdentifiers = new Set<string>()
  const walkTemplate = (node: unknown): void => {
    if (!node || typeof node !== 'object') return
    const n = node as {
      tag?: string
      props?: { exp?: { loc?: { source?: string } } }[]
      content?: { loc?: { source?: string } }
      children?: unknown[]
    }
    if (n.tag) templateIdentifiers.add(n.tag)
    for (const prop of n.props ?? []) {
      const src = prop.exp?.loc?.source
      if (src) for (const id of extractIdentifiers(src)) templateIdentifiers.add(id)
    }
    // 插值节点（{{ exp }}）的表达式挂在 content 上
    const ownContent = n.content?.loc?.source
    if (ownContent) for (const id of extractIdentifiers(ownContent)) templateIdentifiers.add(id)
    for (const child of n.children ?? []) walkTemplate(child)
  }
  walkTemplate(descriptor.template?.ast)

  // setup 顶层垫行对齐 SFC 真实行号（loc.start.line 为 1-based）
  const pad = (line: number) => '\n'.repeat(Math.max(0, line - 1))
  const virtualName = filePath.replace(/\.vue$/, '.vue.ts')
  const setupContent = scriptSetup ? pad(scriptSetup.loc.start.line) + scriptSetup.content : ''
  const plainContent = script ? pad(script.loc.start.line) + script.content : ''

  const project = getProject()
  let sf: TsSourceFile
  try {
    sf = project.createSourceFile(
      virtualName,
      `${plainContent}\n${setupContent}\nexport {}`,
      { overwrite: true },
    )
  } catch (e) {
    return { ...base, parseError: String(e) }
  }

  // defineExpose 成员（B1 §7：等同导出语义）
  const exposed = new Set<string>()
  for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    if (call.getExpression().getText() !== 'defineExpose') continue
    const arg = call.getArguments()[0]
    if (arg && Node.isObjectLiteralExpression(arg)) {
      for (const prop of arg.getProperties()) {
        if (Node.isPropertyAssignment(prop) || Node.isShorthandPropertyAssignment(prop)) {
          exposed.add(prop.getName())
        }
      }
    }
  }

  const symbols = collectSymbols(sf, filePath)
    .map((s) => {
      // B1 §7：编译宏不建符号
      if (SETUP_MACROS.has(s.name)) return null
      const isExported = s.isExported || exposed.has(s.name) || templateIdentifiers.has(s.name)
      return { ...s, isExported }
    })
    .filter((s): s is ExtractedSymbol => s !== null)

  return {
    ...base,
    symbols,
    templateIdentifiers: [...templateIdentifiers],
    exposed: [...exposed],
    imports: collectImports(sf),
  }
}
