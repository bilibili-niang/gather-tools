// SQL 格式化 + docker run → compose 内核（W5 sql-prettify / docker 转换，纯函数）
import { bridgeT } from '@pkg/utils'
import { dump as yamlDump } from 'js-yaml'

// —— SQL 轻量格式化 —— //

/** 顶格关键字（出现在行首触发换行） */
const MAJOR_KEYWORDS = /^(SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|UNION ALL|UNION|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE|JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|CROSS JOIN|WITH|RETURNING)\b/i

/** 子句内小关键字（前面断行缩进） */
const INDENT_KEYWORDS = /^(AND|OR|ON|LEFT|RIGHT|INNER|CROSS)\b/i

/** 轻量 SQL 美化：关键字大写、主子句断行缩进、逗号断行；不追求全语法树 */
export function formatSql(sql: string, indentWidth = 2): string {
  const tokens = sql
    .replace(/\s+/g, ' ')
    .replace(/\s*(,)\s*/g, ' $1 ')
    .replace(/\s*(\()\s*/g, ' $1 ')
    .replace(/\s*(\))\s*/g, ' $1 ')
    .trim()
    .split(' ')
    .filter(Boolean)

  const lines: string[] = []
  let indent = 0
  let depth = 0

  const append = (text: string) => {
    if (!lines.length) lines.push(text)
    else lines[lines.length - 1] = `${lines[lines.length - 1]} ${text}`
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    const upper = token.toUpperCase()

    if (token === '(') depth += 1
    if (token === ')') depth = Math.max(0, depth - 1)

    const isBareIdent = /^[A-Za-z_][A-Za-z0-9_]*$/.test(token) && !/^["'`[]/.test(token)
    // 裸关键字大写（字符串字面量与引号标识原样）
    const output = upper !== token && isBareIdent ? upper : token

    if (MAJOR_KEYWORDS.test(token) && depth === 0) {
      indent = 0
      lines.push(upper)
    } else if (token === ',') {
      lines[lines.length - 1] = `${lines[lines.length - 1]},`
    } else if (INDENT_KEYWORDS.test(token) && depth === 0) {
      indent = 1
      lines.push(`${' '.repeat(indentWidth)}${upper}`)
    } else {
      append(output)
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

// —— docker run → docker-compose —— //

export interface DockerRunParseResult {
  yaml: string
  serviceName: string
  warnings: string[]
}

interface ServiceConfig {
  image: string
  container_name?: string
  ports?: string[]
  environment?: string[]
  volumes?: string[]
  restart?: string
  network_mode?: string
  user?: string
  working_dir?: string
  privileged?: boolean
  command?: string
  entrypoint?: string
  hostname?: string
  extra_hosts?: string[]
  labels?: string[]
}

/** 解析 docker run 参数（支持 -p/-v/-e/--name/-d/--restart/--network/-u/-w/--privileged/-h/--add-host/-l/command 位置参数） */
export function dockerRunToCompose(input: string): DockerRunParseResult {
  const text = input.trim().replace(/^docker\s+run\s+/, '')
  if (!text) throw new Error(bridgeT('tools.ui.utils.format.needDocker'))
  const warnings: string[] = []

  const tokens = text.match(/"[^"]*"|'[^']*'|\S+/g) ?? []
  // 解析为增量填充：image 在「未找到镜像名」守卫后必然写入，中间态用 Partial 承载（service 进 compose 前已完整）
  const config: Partial<ServiceConfig> & { detach?: boolean } = {}
  const args: string[] = []
  let i = 0

  const ports: string[] = []
  const environments: string[] = []
  const volumes: string[] = []
  const extraHosts: string[] = []
  const labels: string[] = []
  let serviceName = 'app'
  let command: string[] = []

  const next = (): string => {
    i += 1
    if (i >= tokens.length) throw new Error(bridgeT('tools.ui.utils.format.paramMissing', { p: tokens[i - 1] }))
    return tokens[i].replace(/^["']|["']$/g, '')
  }

  for (; i < tokens.length; i += 1) {
    const token = tokens[i].replace(/^["']|["']$/g, '')
    switch (token) {
      case '-p':
      case '--publish': ports.push(next()); break
      case '-v':
      case '--volume': volumes.push(next()); break
      case '-e':
      case '--env': environments.push(next()); break
      case '--name': {
        const name = next()
        config.container_name = name
        serviceName = name.replace(/[^a-zA-Z0-9_-]/g, '-')
        break
      }
      case '-d':
      case '--detach': config.detach = true; break
      case '--restart': config.restart = mapRestart(next()); break
      case '--network': {
        const network = next()
        if (network === 'host') config.network_mode = 'host'
        else warnings.push(bridgeT('tools.ui.utils.format.networkWarn', { n: network }))
        config.network_mode = config.network_mode ?? network
        break
      }
      case '--network=host': config.network_mode = 'host'; break
      case '-u':
      case '--user': config.user = next(); break
      case '-w':
      case '--workdir': config.working_dir = next(); break
      case '--privileged': config.privileged = true; break
      case '-h':
      case '--hostname': config.hostname = next(); break
      case '--add-host': extraHosts.push(next()); break
      case '-l':
      case '--label': labels.push(next()); break
      case '--entrypoint': config.entrypoint = next(); break
      case '-it':
      case '-i':
      case '-t': warnings.push(bridgeT('tools.ui.utils.format.interactiveWarn', { t: token })); break
      case '--rm': warnings.push(bridgeT('tools.ui.utils.format.rmSkipped')); break
      default: args.push(token)
    }
  }

  if (!args.length) throw new Error(bridgeT('tools.ui.utils.format.noImage'))
  config.image = args[0]
  if (args.length > 1) command = args.slice(1)

  if (ports.length) config.ports = ports
  if (environments.length) config.environment = environments
  if (volumes.length) config.volumes = volumes
  if (extraHosts.length) config.extra_hosts = extraHosts
  if (labels.length) config.labels = labels
  if (command.length) config.command = command.join(' ')

  const { detach, ...service } = config
  void detach

  const compose = {
    services: {
      [serviceName]: service
    }
  }
  return { yaml: yamlDump(compose, { lineWidth: 120 }), serviceName, warnings }
}

/** 校验 --restart 策略（docker 合法值：no / always / unless-stopped / on-failure[:N]），非法抛错 */
function mapRestart(policy: string): string {
  if (policy === 'no' || policy === 'always' || policy === 'unless-stopped' || /^on-failure(:\d+)?$/.test(policy)) {
    return policy
  }
  throw new Error(bridgeT('tools.ui.utils.format.badRestart', { p: policy }))
}

// —— OG meta 标签生成 —— //

export interface OgMetaInput {
  title: string
  description: string
  url: string
  image: string
  siteName: string
  type: string
  twitterCard: boolean
}

const escapeAttr = (value: string): string => value.replace(/"/g, '&quot;')

export function buildOgMeta(input: OgMetaInput): string {
  const attrs = [
    ['og:title', input.title],
    ['og:description', input.description],
    ['og:url', input.url],
    ['og:image', input.image],
    ['og:site_name', input.siteName],
    ['og:type', input.type || 'website']
  ].filter(([, value]) => String(value).trim())

  const lines = attrs.map(([key, value]) => `<meta property="${key}" content="${escapeAttr(String(value))}" />`)
  lines.push('', `<title>${escapeAttr(input.title || '标题')}</title>`)
  if (input.twitterCard) {
    lines.push(
      `<meta name="twitter:card" content="summary${input.image ? '_large_image' : ''}" />`,
      `<meta name="twitter:title" content="${escapeAttr(input.title)}" />`,
      ...(input.description ? [`<meta name="twitter:description" content="${escapeAttr(input.description)}" />`] : []),
      ...(input.image ? [`<meta name="twitter:image" content="${escapeAttr(input.image)}" />`] : [])
    )
  }
  return lines.join('\n')
}
