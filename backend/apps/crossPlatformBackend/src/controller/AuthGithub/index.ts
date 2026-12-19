/**
 * AuthGithub Controller - GitHub OAuth 登录（2026-10-28）
 *
 * 流程：前端弹窗按钮 → GET /api/auth/github（302 GitHub authorize）→
 *       GitHub 回调 GET /api/auth/github/callback → 换 access_token → 拉用户 →
 *       映射本地 User（gh_ 前缀，首次自动建号）→ 签发 JWT → 一次性 ticket →
 *       302 前端 callback 页 → GET /api/auth/github/exchange 换 token+userInfo → setAuth。
 *
 * 配置单一数据源：cron_config key `github_oauth` =
 *   { clientId, clientSecret, frontendBase, callbackBase }（frontendBase 例 https://www.fight4beauty.com/pkg-admin）。
 * 未配置时 /api/auth/github/config 返回 { enabled: false }，前端按钮提示未开放。
 */
import { randomBytes } from 'node:crypto'
import https from 'node:https'
import { routeConfig, middlewares } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtEncryption } from '@behind/utils'
import { jwtMust, roleMust } from '@/middleware'
import { info, error as logError } from '@/config/log4j'
import User from '@/schema/user/index'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { resolveCallbackUrl, resolveCallbackOrigin, resolveFrontOrigin, isValidFrontendBase } from './frontOrigins'

const cronConfigRepo = new CronConfigRepository()

interface GithubOauthConfig {
  clientId: string
  clientSecret: string
  frontendBase: string
  callbackBase?: string
}

const CONFIG_KEY = 'github_oauth'
const DEFAULT_CALLBACK_BASE = 'https://play.fight4beauty.com'

const USER_API = 'https://api.github.com/user'
const AUTHORIZE_API = 'https://github.com/login/oauth/authorize'

/** state / ticket 内存表（进程内，10 分钟过期一次性消费；单实例部署口径）。
 *  state 值带 userId 即为「绑定态」（绑定到该登录用户），不带为登录态。 */
interface GithubStatePayload {
  exp: number
  userId?: string
  syncProfile?: boolean
  /** 发起授权的前端 origin（authorize 时白名单校验后写入，callback 302 回跳用） */
  front?: string
}
const stateStore = new Map<string, GithubStatePayload>()
const ticketStore = new Map<string, { token: string; userInfo: object; expires: number }>()

const saveState = (state: string, payload: { userId?: string; syncProfile?: boolean; front?: string } = {}): Map<string, GithubStatePayload> =>
  stateStore.set(state, { ...payload, exp: Date.now() + 10 * 60_000 })
const takeState = (state: string): { userId?: string; syncProfile?: boolean; front?: string } | null => {
  const hit = stateStore.get(state)
  stateStore.delete(state)
  if (!hit || hit.exp < Date.now()) return null
  const { exp: _exp, ...payload } = hit
  return payload
}

/** 回跳来源白名单见 ./frontOrigins（2026-12-03 抽出为多生产域纯函数，便于单测）。 */
const saveTicket = (ticket: string, payload: { token: string; userInfo: object }): Map<string, { token: string; userInfo: object; expires: number }> =>
  ticketStore.set(ticket, { ...payload, expires: Date.now() + 5 * 60_000 })
const takeTicket = (ticket: string): { token: string; userInfo: object } | null => {
  const hit = ticketStore.get(ticket)
  ticketStore.delete(ticket)
  if (!hit || hit.expires < Date.now()) return null
  return { token: hit.token, userInfo: hit.userInfo }
}

async function getOauthConfig(): Promise<GithubOauthConfig | null> {
  const conf = await cronConfigRepo.getJson<GithubOauthConfig>(CONFIG_KEY, {
    clientId: '',
    clientSecret: '',
    frontendBase: '',
    callbackBase: DEFAULT_CALLBACK_BASE
  })
  return conf.clientId && conf.clientSecret && conf.frontendBase ? conf : null
}

function buildAuthorizeUrl(conf: GithubOauthConfig, state: string, front?: unknown): string {
  const params = new URLSearchParams({
    client_id: conf.clientId,
    scope: 'read:user',
    state,
    redirect_uri: resolveCallbackUrl(conf, front)
  })
  return `${AUTHORIZE_API}?${params}`
}

/**
 * token 交换专用（2026-10-28 生产实测）：服务器出站 github.com:443 被墙（000 超时），
 * 但 GitHub 官方 IP 140.82.121.4 直连正常（IP 直连 + SNI/Host 保持 github.com 即真实应答）。
 * 用 node https 显式 host=IP + servername=SNI 绕过 DNS；多 IP 顺序尝试；api.github.com 拉用户不受影响（本就通）。
 */
const GITHUB_COM_IPS = ['140.82.121.4', '140.82.114.4', '20.205.243.166']

function exchangeCodeViaIp(code: string, conf: GithubOauthConfig): Promise<{ access_token?: string; error?: string }> {
  const body = JSON.stringify({ client_id: conf.clientId, client_secret: conf.clientSecret, code })
  const attempt = (ip: string): Promise<{ access_token?: string; error?: string }> =>
    new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: ip,
          servername: 'github.com',
          path: '/login/oauth/access_token',
          method: 'POST',
          timeout: 15000,
          headers: {
            Host: 'github.com',
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'User-Agent': 'zandian-quiz'
          }
        },
        (res) => {
          let data = ''
          res.on('data', (chunk) => (data += chunk))
          res.on('end', () => {
            try {
              resolve(JSON.parse(data))
            } catch {
              reject(new Error(`GitHub 响应非 JSON: ${data.slice(0, 120)}`))
            }
          })
        }
      )
      req.on('timeout', () => req.destroy(new Error('timeout')))
      req.on('error', reject)
      req.write(body)
      req.end()
    })

  return (async () => {
    let lastErr: Error | null = null
    for (const ip of GITHUB_COM_IPS) {
      try {
        const result = await attempt(ip)
        if (result.error) return { error: result.error } // GitHub 明确应答（凭据/code 无效）不再换 IP
        return result
      } catch (e) {
        lastErr = e as Error
      }
    }
    throw lastErr ?? new Error('GitHub 全部 IP 连接失败')
  })()
}

/** userName 映射：优先按 githubId 找已绑定账号（绑定用户 GitHub 登录直达本人账号），
 *  找不到再按 gh_ 前缀找历史 GitHub 号或建新号（User 模型 Length max 32）；冲突补随机后缀 */
async function upsertGithubUser(login: string, avatar: string | null, githubId: number): Promise<User> {
  const bound = await User.findOne({ where: { githubId } as any })
  if (bound) return bound
  const base = `gh_${login}`.slice(0, 30)
  let userName = base
  const exists = await User.findOne({ where: { userName: base } as any })
  if (exists) return exists
  // 截断后与其他用户撞名时补随机后缀重试
  for (let i = 0; i < 3; i++) {
    const clash = await User.findOne({ where: { userName } as any })
    if (!clash) break
    userName = `${base.slice(0, 28)}${randomBytes(1).toString('hex')}`
  }
  return User.create({
    userName,
    password: randomBytes(24).toString('hex'), // 随机不可逆：GitHub 用户不走密码登录
    avatar,
    status: 1
  } as any)
}

/** 把 GitHub 身份绑定到已有账号：githubId 唯一性双向校验；
 *  syncProfile=true 时用 GitHub 头像/邮箱覆盖本账号的 avatar/email（仅这两个个性化字段，不动 userName/密码/角色）。
 *  返回 null=成功，否则返回错误标识（302 回前端 github_error）。 */
async function bindGithubToUser(userId: string, gh: { id: number; login: string; avatar_url?: string; email?: string | null }, syncProfile: boolean): Promise<string | null> {
  const user = await User.findByPk(userId)
  if (!user) return 'bind_user_gone'
  if (user.githubId && user.githubId !== gh.id) return 'bind_conflict'
  const taken = await User.findOne({ where: { githubId: gh.id } as any })
  if (taken && taken.id !== user.id) return 'bind_taken'
  const updates: Record<string, unknown> = { githubId: gh.id, githubLogin: String(gh.login) }
  if (syncProfile) {
    if (gh.avatar_url) updates.avatar = gh.avatar_url
    if (gh.email) updates.email = gh.email
  }
  await user.update(updates as any)
  return null
}

class AuthGithubController {
  /** 前端弹窗探测：GitHub 登录是否已配置开放 */
  @routeConfig({ method: 'get', path: '/auth/github/config', summary: 'GitHub 登录配置探测', tags: ['GitHub登录'] })
  async config(ctx: Context) {
    const conf = await getOauthConfig()
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: { enabled: !!conf } })
  }

  /** 管理端配置读取（明文，仅 admin；TMDB 配置管理同口径，cron_config 单一数据源） */
  @routeConfig({ method: 'get', path: '/auth/github/config-admin', summary: 'GitHub OAuth 配置读取（admin）', tags: ['GitHub登录'] })
  @middlewares([jwtMust, roleMust('admin')])
  async configAdmin(ctx: Context) {
    const conf = await cronConfigRepo.getJson<GithubOauthConfig>(CONFIG_KEY, {
      clientId: '',
      clientSecret: '',
      frontendBase: '',
      callbackBase: DEFAULT_CALLBACK_BASE
    })
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: conf })
  }

  /** 管理端配置保存（仅 admin）：clientId/clientSecret/frontendBase 必填，callbackBase 缺省回落 play 直连域 */
  @routeConfig({ method: 'put', path: '/auth/github/config-admin', summary: 'GitHub OAuth 配置保存（admin）', tags: ['GitHub登录'] })
  @middlewares([jwtMust, roleMust('admin')])
  async configAdminSave(ctx: Context) {
    const body = ctx.request.body as Partial<GithubOauthConfig> | undefined
    const existing = await cronConfigRepo.getJson<GithubOauthConfig>(CONFIG_KEY, {
      clientId: '',
      clientSecret: '',
      frontendBase: '',
      callbackBase: DEFAULT_CALLBACK_BASE
    })
    const { clientId, clientSecret, frontendBase } = body ?? {}
    const callbackBase = typeof body?.callbackBase === 'string' && body.callbackBase.trim()
      ? body.callbackBase.trim()
      : existing.callbackBase || DEFAULT_CALLBACK_BASE
    // 本地回环地址只允许开发环境写入；生产进程仍只接受已知生产回调域。
    const allowLocalOrigin = process.env.NODE_ENV !== 'production'
    const callbackOrigin = resolveCallbackOrigin(callbackBase, { allowLocal: allowLocalOrigin })
    if (typeof clientId !== 'string' || !clientId.trim() || typeof clientSecret !== 'string' || !clientSecret.trim()) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: 'clientId 与 clientSecret 必填', data: null })
      return
    }
    if (!isValidFrontendBase(frontendBase, { allowLocal: allowLocalOrigin })) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: 'frontendBase 必须是合法的 http(s) 地址，本地开发仅允许 localhost/127.0.0.1', data: null })
      return
    }
    if (!callbackOrigin) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: 'callbackBase 必须是已知生产回调域，开发环境可使用本地回环地址', data: null })
      return
    }
    await cronConfigRepo.setJson(CONFIG_KEY, {
      clientId: clientId.trim(),
      clientSecret: clientSecret.trim(),
      frontendBase: frontendBase.trim(),
      callbackBase: callbackOrigin
    })
    info(`[GithubOAuth] 配置已更新 frontendBase=${frontendBase.trim()} callbackBase=${callbackOrigin}`)
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已保存', data: null })
  }

  /** 302 跳 GitHub 授权页（未配置 302 回前端带错误参数） */
  @routeConfig({ method: 'get', path: '/auth/github', summary: 'GitHub OAuth 授权入口', tags: ['GitHub登录'] })
  async authorize(ctx: Context) {
    const conf = await getOauthConfig()
    if (!conf) {
      ctx.redirect(`${conf?.frontendBase || ''}/?github_error=not_configured`)
      return
    }
    const state = randomBytes(12).toString('hex')
    // front：前端当前 origin（本地点登录时经 vite proxy 进来，Referer/host 均不可靠，由前端显式传）
    const { front } = ctx.query as { front?: string }
    saveState(state, { front: resolveFrontOrigin(conf, front) })
    // 显式带 redirect_uri：旧 api 隧道已废弃，GitHub OAuth App 必须登记 play/www 回调域
    ctx.redirect(buildAuthorizeUrl(conf, state, front))
  }

  /** GitHub 回调：换 token → 拉用户 → 映射/建号 → 签发本地 JWT → 一次性 ticket → 302 前端 callback 页 */
  @routeConfig({ method: 'get', path: '/auth/github/callback', summary: 'GitHub OAuth 回调', tags: ['GitHub登录'] })
  async callback(ctx: Context) {
    const conf = (await getOauthConfig()) || { clientId: '', clientSecret: '', frontendBase: '' }
    const back = (err?: string, ticket?: string, bindResult?: string, front?: string) => {
      // 落地点用 query（2026-10-28：/auth/github-callback 独立页路由在部分构建下
      // 因循环依赖初始化失败不注册，首页必可达；App.vue 全局消费 github_ticket/github_error）
      // front 是 state 里登记的发起页完整 URL（含 path 不含 query，白名单已校验）——绑定场景
      // 落回发起页（/setting/profile）让提示原地弹；登录场景前端只传 origin → 落首页。
      // state 校验失败的路径拿不到 payload，回落 frontendBase（可能带子路径，补 /? 保持原行为）
      if (front) {
        const sep = front.includes('?') ? '&' : '?'
        if (err) return ctx.redirect(`${front}${sep}github_error=${err}`)
        if (bindResult) return ctx.redirect(`${front}${sep}github_bind=${bindResult}`)
        return ctx.redirect(`${front}${sep}github_ticket=${ticket}`)
      }
      const base = conf.frontendBase || ''
      if (err) return ctx.redirect(`${base}/?github_error=${err}`)
      if (bindResult) return ctx.redirect(`${base}/?github_bind=${bindResult}`)
      ctx.redirect(`${base}/?github_ticket=${ticket}`)
    }
    // front 提到 try 外：catch（GitHub 出站全挂等异常）也要带回发起页，
    // 否则 server 错误落 frontendBase 首页——用户在设置页发起绑定却被甩到首页（2026-11-13 实测）
    let front: string | undefined
    try {
      const { code, state } = ctx.query as { code?: string; state?: string }
      const statePayload = state ? takeState(state) : null
      front = statePayload?.front
      if (!code || !state || !statePayload) {
        logError('[GithubOAuth] 回调 state 校验失败')
        return back('state')
      }
      // code → access_token（IP 直连绕 github.com DNS 阻断，见 exchangeCodeViaIp 注释）
      const tokenJson = await exchangeCodeViaIp(code, conf)
      const accessToken = tokenJson?.access_token
      if (!accessToken) {
        logError(`[GithubOAuth] 换 token 失败: ${JSON.stringify(tokenJson)?.slice(0, 200)}`)
        return back('token', undefined, undefined, front)
      }
      // access_token → GitHub 用户
      const userRes = await fetch(USER_API, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/vnd.github+json', 'User-Agent': 'zandian-quiz' }
      })
      const gh: any = await userRes.json().catch(() => null)
      if (!gh?.id || !gh?.login) {
        logError('[GithubOAuth] 拉取 GitHub 用户失败')
        return back('user', undefined, undefined, front)
      }
      // 绑定态：GitHub 身份挂到 state 里指定的登录用户，成功 302 回前端带 github_bind=ok
      if (statePayload.userId) {
        const bindErr = await bindGithubToUser(String(statePayload.userId), gh, !!statePayload.syncProfile)
        if (bindErr) return back(bindErr, undefined, undefined, front)
        info(`[GithubOAuth] GitHub 绑定成功 userId=${statePayload.userId} login=${gh.login}`)
        return back(undefined, undefined, 'ok', front)
      }
      // 映射/建号 + 签发本地 JWT
      const user = await upsertGithubUser(String(gh.login), gh.avatar_url ?? null, Number(gh.id))
      const plain = user.toJSON()
      const { password: _, ...userWithoutPassword } = plain
      const jwt = jwtEncryption(userWithoutPassword)
      const userInfo = { id: plain.id, userName: plain.userName, avatar: plain.avatar ?? gh.avatar_url ?? null }
      const ticket = randomBytes(16).toString('hex')
      saveTicket(ticket, { token: jwt, userInfo })
      info(`[GithubOAuth] GitHub 用户登录 userName=${plain.userName}`)
      return back(undefined, ticket, undefined, front)
    } catch (e) {
      logError(`[GithubOAuth] 回调异常: ${String((e as Error)?.message || e).slice(0, 200)}`)
      return back('server', undefined, undefined, front)
    }
  }

  /** 绑定入口（账号设置-安全绑定 tab）：jwtMust 拿登录态，生成绑定态 state，返回 GitHub 授权 URL 由前端整页跳转。
   *  syncProfile=true 时回调成功后用 GitHub 头像/邮箱覆盖本账号 avatar/email。 */
  @routeConfig({ method: 'post', path: '/auth/github/bind', summary: '发起 GitHub 账号绑定', tags: ['GitHub登录'] })
  @middlewares([jwtMust])
  async bind(ctx: Context) {
    const conf = await getOauthConfig()
    if (!conf) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: 'GitHub 登录未配置', data: null })
      return
    }
    const { syncProfile, front } = ctx.query as { syncProfile?: string; front?: string }
    // User 主键是 UUID 字符串（BaseModel DataType.UUID），禁止 Number() 转换（会变 NaN 查库报错）
    const userId = String((ctx as any).decode?.id ?? '')
    const state = randomBytes(12).toString('hex')
    // front 与登录入口同口径（白名单校验后随 state 回跳），绑定回跳跟随发起页而非固定 frontendBase
    saveState(state, { userId, syncProfile: syncProfile === 'true', front: resolveFrontOrigin(conf, front) })
    ctx.body = ctxBody({
      success: true,
      code: ResponseCode.OK,
      msg: 'ok',
      data: { authorizeUrl: buildAuthorizeUrl(conf, state, front) }
    })
  }

  /** 解绑：清当前登录账号的 githubId/githubLogin。GitHub 独立建的号（gh_ 前缀、随机密码）解绑后只能走密码登录。 */
  @routeConfig({ method: 'delete', path: '/auth/github/bind', summary: '解绑 GitHub 账号', tags: ['GitHub登录'] })
  @middlewares([jwtMust])
  async unbind(ctx: Context) {
    const userId = String((ctx as any).decode?.id ?? '')
    const user = await User.findByPk(userId)
    if (!user?.githubId) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '当前账号未绑定 GitHub', data: null })
      return
    }
    await user.update({ githubId: null, githubLogin: null } as any)
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已解绑', data: null })
  }

  /** 绑定状态探测：当前登录账号是否已绑定 GitHub（安全绑定 tab 渲染用） */
  @routeConfig({ method: 'get', path: '/auth/github/bind-status', summary: 'GitHub 绑定状态', tags: ['GitHub登录'] })
  @middlewares([jwtMust])
  async bindStatus(ctx: Context) {
    const user = await User.findByPk(String((ctx as any).decode?.id ?? ''))
    ctx.body = ctxBody({
      success: true,
      code: ResponseCode.OK,
      msg: 'ok',
      data: { bound: !!user?.githubId, githubLogin: user?.githubLogin ?? null }
    })
  }

  /** 前端 callback 页用 ticket 一次性换取 token+userInfo（交换后 ticket 即失效） */
  @routeConfig({ method: 'get', path: '/auth/github/exchange', summary: 'ticket 换取登录态（一次性）', tags: ['GitHub登录'] })
  async exchange(ctx: Context) {
    const { ticket } = ctx.query as { ticket?: string }
    const hit = ticket ? takeTicket(ticket) : null
    if (!hit) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '票据无效或已过期', data: null })
      return
    }
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: hit })
  }
}

export default AuthGithubController
