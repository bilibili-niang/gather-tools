/**
 * 权限收集插件（权限体系重建 P1-1，2026-11-18）
 *
 * 扫描产出 `permission-manifest.json`（提交进仓库，部署后经 POST /permission/sync-frontend 入树）：
 *   - pages：app 层 views 路由文件的 routeMeta（path 派生 page 码，routeMeta.permission 覆盖优先）
 *   - sections / actions：模板与组件里的 `v-auth="'code'"`、`v-auth={['a','b']}`、
 *     `<Auth code="…">` / `<Auth codes={[…]}>` 字面量（动态拼接的码不可静态收集——
 *     强制字面量是特性不是缺陷，保证零手工登记）
 *
 * 运行方式：
 *   - 构建：vite build 收尾（closeBundle）自动产出；内容无变化不重写（防 generatedAt 抖动刷 diff）
 *   - 手动：pnpm exec tsx vite-plugin-permission-collect.ts（在 apps/admin 目录下）
 *
 * ⚠️ 扫描排除规则必须与 router/auto.ts 的 glob 保持一致（B14 复核文化）：
 *   views 下 components 子目录、views/resume、views/share-public、views/test、views/demo
 *   改任何一条必须两处同步，否则路由与 manifest 静默错位。
 *   （块注释里不能写含星号斜杠的 glob 形态，会提前终止注释——此处刻意用文字描述）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

export interface ManifestPage {
  path: string
  code: string
  title: string
}

export interface ManifestSection {
  code: string
  module: string
  file: string
}

export interface ManifestAction {
  code: string
  module: string
  file: string
}

export interface PermissionManifest {
  generatedAt: string
  pages: ManifestPage[]
  sections: ManifestSection[]
  actions: ManifestAction[]
}

/** 本插件所在目录 = apps/admin（vite 配置与 CLI 两种运行方式下都正确） */
const APP_DIR = fileURLToPath(new URL('.', import.meta.url))
const MANIFEST_PATH = path.join(APP_DIR, 'permission-manifest.json')

/** 权限码字面量：user:create / share:stats-panel 等（域:动作，全小写驼峰/连字符） */
const CODE_LITERAL = /['"]([a-z][a-z0-9-]*:[a-z0-9-]+)['"]/g
/** 无引号单码（TSX v-auth="user:create" 属性值形态） */
const CODE_BARE = /\b([a-z][a-z0-9-]*:[a-z0-9-]+)\b/

/** 与 router/auto.ts glob 对齐的 views 排除清单 */
const EXCLUDED_VIEW_SEGMENTS = ['/components/', '/resume/', '/share-public/', '/test/', '/demo/']

const isExcludedViewFile = (relPosix: string): boolean => {
  if (!/\/index\.(tsx|vue)$/i.test(relPosix)) return true
  return EXCLUDED_VIEW_SEGMENTS.some(seg => relPosix.includes(seg))
}

/** path → page 码派生：/user/list → user:list；单段 /tools → tools:tools。
 * 段名统一小写（§2.1 全小写规范）：驼峰目录如 /admin/shareHealth → admin:sharehealth
 * （CI 对账测试② 2026-11-19 实测抓到 admin:shareHealth 违规后补的归一） */
const derivePageCode = (routePath: string, declared?: string): string | undefined => {
  if (declared) return declared
  const segs = routePath.split('/').filter(Boolean).map(s => s.toLowerCase())
  if (segs.length === 0) return undefined
  if (segs.length === 1) return `${segs[0]}:${segs[0]}`
  return `${segs[0]}:${segs[segs.length - 1]}`
}

const moduleOf = (code: string) => code.split(':')[0]

/** 去掉注释再提取，防示例注释误收（如源码里写法示例 `'user:export'`） */
const stripComments = (code: string): string =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

/** 从任意表达式文本中提取权限码字面量（'a:b' / "a:b" / 裸 a:b） */
const extractCodes = (expr: string): string[] => {
  const out = new Set<string>()
  for (const m of expr.matchAll(CODE_LITERAL)) out.add(m[1])
  if (out.size === 0) {
    const bare = expr.match(CODE_BARE)
    if (bare) out.add(bare[1])
  }
  return [...out]
}

/** 扫描 v-auth 指令出现点，返回权限码（mode 含 disable 也归 action） */
const scanVAuth = (code: string): { codes: string[] } => {
  const out = new Set<string>()
  const attrDouble = /v-auth(?:\.[a-zA-Z]+)?\s*=\s*"([^"]*)"/g
  const attrCurly = /v-auth(?:\.[a-zA-Z]+)?\s*=\s*\{([^}]*)\}/g
  for (const re of [attrDouble, attrCurly]) {
    for (const m of code.matchAll(re)) extractCodes(m[1]).forEach(c => out.add(c))
  }
  return { codes: [...out] }
}

/** 扫描 <Auth> 组件出现点：code / codes 属性，mode="section" 归 section */
const scanAuth = (code: string): { codes: string[]; section: boolean } => {
  const out = new Set<string>()
  // Auth 开标签范围（粗粒度：到 > 为止，覆盖 code/codes/mode 属性）
  const tagRe = /<Auth\b[^>]*>/g
  let section = false
  for (const m of code.matchAll(tagRe)) {
    const tag = m[0]
    if (/mode\s*=\s*["']section["']/.test(tag)) section = true
    const propStr = tag.match(/codes\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/)
    const propOne = tag.match(/code\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/)
    const expr = propStr ? (propStr[1] ?? propStr[2] ?? propStr[3] ?? '') : propOne ? (propOne[1] ?? propOne[2] ?? propOne[3] ?? '') : ''
    if (expr) extractCodes(expr).forEach(c => out.add(c))
  }
  return { codes: [...out], section }
}

/** 递归收集目录下可扫描文件 */
const walkFiles = (dir: string, exts: RegExp, skipDirs: RegExp[] = []): string[] => {
  const out: string[] = []
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (skipDirs.some(re => re.test(entry.name))) continue
      out.push(...walkFiles(full, exts, skipDirs))
    } else if (exts.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

/** 解析 `export const routeMeta = { … }` 块（title / permission 字面量） */
const parseRouteMeta = (source: string): { title?: string; permission?: string } | null => {
  const m = source.match(/export\s+const\s+routeMeta[^=]*=\s*\{([\s\S]*?)\n\}/)
  if (!m) return null
  const block = stripComments(m[1])
  const title = block.match(/title:\s*['"]([^'"]+)['"]/)
  const permission = block.match(/permission:\s*['"]([^'"]+)['"]/)
  return { title: title?.[1], permission: permission?.[1] }
}

/** 生成权限清单（纯函数，供插件 closeBundle 与 CLI 直跑共用） */
export const generateManifest = (): PermissionManifest => {
  const pages: ManifestPage[] = []
  const sectionMap = new Map<string, ManifestSection>()
  const actionMap = new Map<string, ManifestAction>()

  // 1) app 层 views：routeMeta → pages；同时收集 v-auth / <Auth>
  const viewsDir = path.join(APP_DIR, 'src', 'views')
  for (const file of walkFiles(viewsDir, /\.(tsx|vue)$/i)) {
    const rel = path.relative(APP_DIR, file).split(path.sep).join('/')
    const relFromViews = path.relative(viewsDir, file).split(path.sep).join('/')
    const source = fs.readFileSync(file, 'utf8')
    const scanned = stripComments(source)

    if (!isExcludedViewFile('/' + relFromViews)) {
      const meta = parseRouteMeta(source)
      if (meta) {
        const routePath = '/' + relFromViews.replace(/\/index\.(tsx|vue)$/i, '')
        const code = derivePageCode(routePath, meta.permission)
        if (code) {
          pages.push({ path: routePath, code, title: meta.title || code })
        }
      }
    }

    const auth = scanAuth(scanned)
    const vauth = scanVAuth(scanned)
    vauth.codes.forEach(code => {
      if (!actionMap.has(code)) actionMap.set(code, { code, module: moduleOf(code), file: rel })
    })
    auth.codes.forEach(code => {
      if (auth.section) {
        if (!sectionMap.has(code)) sectionMap.set(code, { code, module: moduleOf(code), file: rel })
      } else if (!actionMap.has(code)) {
        actionMap.set(code, { code, module: moduleOf(code), file: rel })
      }
    })
  }

  // 2) @pkg/core：组件/指令层的 v-auth、<Auth> 标注（app 引用的业务通用组件在此）
  const coreSrcDir = path.resolve(APP_DIR, '..', '..', 'packages', 'core', 'src')
  for (const file of walkFiles(coreSrcDir, /\.(tsx|vue)$/, [/^auth$/, /^directives$/])) {
    const rel = path.relative(APP_DIR, file).split(path.sep).join('/')
    const scanned = stripComments(fs.readFileSync(file, 'utf8'))
    const auth = scanAuth(scanned)
    const vauth = scanVAuth(scanned)
    vauth.codes.forEach(code => {
      if (!actionMap.has(code)) actionMap.set(code, { code, module: moduleOf(code), file: rel })
    })
    auth.codes.forEach(code => {
      if (auth.section) {
        if (!sectionMap.has(code)) sectionMap.set(code, { code, module: moduleOf(code), file: rel })
      } else if (!actionMap.has(code)) {
        actionMap.set(code, { code, module: moduleOf(code), file: rel })
      }
    })
  }

  // section 与 action 同码冲突时以 action 为准（一码一节点，树上归 action 组）
  sectionMap.forEach((_, code) => {
    if (actionMap.has(code)) sectionMap.delete(code)
  })

  pages.sort((a, b) => a.path.localeCompare(b.path))
  const sections = [...sectionMap.values()].sort((a, b) => a.code.localeCompare(b.code))
  const actions = [...actionMap.values()].sort((a, b) => a.code.localeCompare(b.code))

  return { generatedAt: new Date().toISOString(), pages, sections, actions }
}

/** 内容（忽略 generatedAt）对比，无变化不落盘 */
export const writeManifest = (manifestPath: string = MANIFEST_PATH): { written: boolean; manifest: PermissionManifest } => {
  const manifest = generateManifest()
  const content = JSON.stringify(manifest, null, 2) + '\n'
  if (fs.existsSync(manifestPath)) {
    const prev = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as PermissionManifest
    const { generatedAt: _a, ...prevBody } = prev
    const { generatedAt: _b, ...nextBody } = manifest
    if (JSON.stringify(prevBody) === JSON.stringify(nextBody)) {
      return { written: false, manifest: prev }
    }
  }
  fs.writeFileSync(manifestPath, content, 'utf8')
  return { written: true, manifest }
}

/** vite 插件：构建收尾产出 manifest */
export const permissionCollect = (): Plugin => ({
  name: 'permission-collect',
  apply: 'build',
  closeBundle() {
    const { written, manifest } = writeManifest()
    // eslint-disable-next-line no-console
    console.log(
      `[permission-collect] ${written ? '已更新' : '无变化'} permission-manifest.json：` +
      `pages ${manifest.pages.length} / sections ${manifest.sections.length} / actions ${manifest.actions.length}`
    )
  }
})

export default permissionCollect

// CLI 直跑：pnpm exec tsx vite-plugin-permission-collect.ts
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  const { written, manifest } = writeManifest()
  // eslint-disable-next-line no-console
  console.log(
    `[permission-collect] ${written ? '已写入' : '无变化'} ${MANIFEST_PATH}\n` +
    `  pages ${manifest.pages.length} / sections ${manifest.sections.length} / actions ${manifest.actions.length}`
  )
}
