/**
 * 公共 LLM 客户端 —— 适配器注册表（服务方：AiReviewService / Workflow 编排 LLM 节点）
 *
 * 来源：.temp/share-ai-review/llmClient.mts（2026-09-14 服务端化移植，实测通过的参数与阈值）
 * 2026-09-15 适配器化：协议实现与 provider 注册解耦，AI_REVIEW_PROVIDER 标识符一键切换。
 * 2026-10-19 自 service/Share/AiReviewService/ 上移为公共服务（工作流平台复用，行为零变化）。
 *
 * 可用适配器（标识符 → 通道）：
 *   - stepfun（外网用）：Step Plan 订阅端点 https://api.stepfun.com/step_plan/v1/chat/completions
 *     （OpenAI 兼容协议，HTTPS 直连）；可用模型含 step-3.7-flash / step-3.5-flash / step-router-v1 等
 *   - litellm（公司内网用）：内网 LiteLLM 网关 http://172.21.103.57:4000/v1/messages（Anthropic 协议，
 *     必走公司代理 http://172.21.101.102:8050）；模型由 AI_REVIEW_MODEL 指定（缺省 MiniMax-M3）
 *   - m3（公司内网用·快捷）：同 litellm 网关，模型锁定 MiniMax-M3（内网免费），无需再配模型
 *
 * 切换方式（2026-11-09 DB 配置化）：供应商与密钥存 cron_config（llmProviderConfigService），
 * 管理后台「AI 供应商」页维护（编辑 key / 启停 / 设默认），每次调用动态解析——改配置下一轮任务即生效，
 * 无需重启服务；env AI_REVIEW_PROVIDER / 各通道 key 仅作首次播种，播种后运行时只认 DB。
 * 实测：step-3.7-flash 是推理模型（推理与答案共享 token 预算），max_tokens 不足时 content 为空——
 * 审查调用预算 8000（大合集推理+输出长，实测 4000 会被推理耗尽）、探活 512（2026-09-14 实测结论）。
 */
import http from 'node:http'
import { recordUsageSafe } from './usageLedger'
import https from 'node:https'

// ---- StepFun 通道配置（Step Plan 订阅端点）----
const STEPFUN_API_HOST = process.env.AI_REVIEW_STEPFUN_HOST || 'api.stepfun.com'
const STEPFUN_CHAT_PATH = process.env.AI_REVIEW_STEPFUN_PATH || '/step_plan/v1/chat/completions'

// ---- LiteLLM 内网通道配置 ----
const GATEWAY_HOST = process.env.AI_REVIEW_GATEWAY_HOST || '172.21.103.57'
const GATEWAY_PORT = Number(process.env.AI_REVIEW_GATEWAY_PORT || 4000)
const PROXY_HOST = process.env.AI_REVIEW_PROXY_HOST || '172.21.101.102'
const PROXY_PORT = Number(process.env.AI_REVIEW_PROXY_PORT || 8050)
/** 内网网关虚拟 key（出内网即不可用；必须通过 env AI_REVIEW_API_KEY 注入，禁止硬编码） */
const LITELLM_KEY = process.env.AI_REVIEW_API_KEY || ''

// ---- 智谱 GLM 通道配置（2026-10-05：用户 Token Plan，OpenAI 兼容 /chat/completions）----
const GLM_API_HOST = process.env.AI_REVIEW_GLM_HOST || 'open.bigmodel.cn'
/** 默认走智谱 GLM Coding Plan 专属端点（/api/coding 前缀，消耗订阅套餐额度）——
 *  普通端点 /api/paas/v4 走钱包余额，订阅用户的 key 调它必 429「余额不足」（2026-10-06 实测踩坑）；
 *  普通 API 计费用户 env 设 AI_REVIEW_GLM_PATH=/api/paas/v4/chat/completions 覆盖即可 */
const GLM_CHAT_PATH = process.env.AI_REVIEW_GLM_PATH || '/api/coding/paas/v4/chat/completions'

/**
 * 不可重试错误（401/403 鉴权/额度/权限类），触发后整轮熔断。
 * 错误家族归属（总案 P4）：领域语义错误，非「带 code 直出 HTTP」的业务错误——
 * 不继承 BusinessError（避免 getErrorCode 把内部诊断码误透传给客户端），
 * 消费方一律 instanceof 精确捕获。
 */
export class LlmFatalError extends Error {}

/**
 * 内容拒审错误（2026-09-15 实测：MiniMax 输入侧敏感词拦截，HTTP 500 响应体含 new_sensitive）：
 * 输入本身被模型网关拒绝——重试必然再拒，但只影响单条（不像额度类错误会拖垮整轮）。
 * 调用方（AiReviewService）应捕获后走净化输入重审或标记待人工，不要写 failed。
 * 错误家族归属同 LlmFatalError（领域语义错误，不进 BusinessError 家族）。
 */
export class LlmContentRejectedError extends Error {}

/** 各网关「输入内容被拒」的特征串（MiniMax new_sensitive / 通用 content_filter 等） */
const CONTENT_REJECTED_PATTERN = /new_sensitive|sensitive_word|content_filter|input_sensitive/i

/** content 空的准确诊断：思考模型（step-3.7-flash/glm-4.6 等）推理与答案共享 max_tokens 预算，
 *  预算被推理吃光时 content 恒空（finish_reason=length）——报错必须指向预算/通道，而非笼统「无内容」 */
function emptyContentError(json: any, label: string): Error {
  const choice = json?.choices?.[0] ?? {}
  const finish = String(choice.finish_reason || 'unknown')
  const reasoningLen = String(choice.message?.reasoning || choice.message?.reasoning_content || '').length
  if (finish === 'length') {
    return new Error(
      `${label} 输出预算耗尽于思考阶段（finish_reason=length，已思考 ${reasoningLen} 字未产出最终答案）——需加大 max_tokens 或换通道：${JSON.stringify(json).slice(0, 160)}`
    )
  }
  return new Error(`${label} 响应无文本内容（finish_reason=${finish}）：${JSON.stringify(json).slice(0, 300)}`)
}

export interface ChatOptions {
  system: string
  user: string
  maxTokens?: number
  /** 节点级通道覆盖（工作流 LLM 节点）；缺省走 AI_REVIEW_PROVIDER 全局解析 */
  provider?: string
}

export interface ChatResult {
  text: string
  usage: any
}

/** LLM 适配器：一个标识符对应一条完整通道（协议 + 端点 + 默认模型） */
export interface LlmAdapter {
  /** 注册标识符（AI_REVIEW_PROVIDER 的取值） */
  id: string
  /** 人读名称（日志/调试/未来管理页展示用） */
  label: string
  /** 该通道默认模型（env AI_REVIEW_MODEL 可覆盖，lockedModel 存在时除外） */
  defaultModel: string
  /** 锁定模型：快捷标识符用（选它即确定模型，env 也不覆盖），保证「一键切换」语义确定 */
  lockedModel?: string
  /** 单次对话（不含重试；网络/5xx 抖动由外层 chat 统一重试一次）；apiKey 由 resolveChannel 按解析出的供应商记录传入 */
  chatOnce(options: ChatOptions, model: string, apiKey: string): Promise<ChatResult>
}

/** 解析出的可用通道：适配器（协议/端点/模型）+ 本次调用使用的密钥 */
export interface ResolvedChannel {
  adapter: LlmAdapter
  apiKey: string
}

/** StepFun：OpenAI 兼容 /chat/completions，HTTPS 直连（外网环境） */
function stepfunOnce({ system, user, maxTokens = MAX_TOKENS }: ChatOptions, model: string, apiKey: string): Promise<ChatResult> {
  const body = JSON.stringify({
    model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    stream: false
  })
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: STEPFUN_API_HOST,
        port: 443,
        method: 'POST',
        path: STEPFUN_CHAT_PATH,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: TIMEOUT_MS
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8')
          const status = res.statusCode || 0
          if (status === 401 || status === 403) {
            return reject(new LlmFatalError(`StepFun 拒绝(${status})，key/额度/模型权限问题：${text.slice(0, 300)}`))
          }
          if (status === 429) {
            return reject(new Error(`StepFun 限流(429)：${text.slice(0, 200)}`))
          }
          if (status >= 500) {
            if (CONTENT_REJECTED_PATTERN.test(text)) {
              return reject(new LlmContentRejectedError(`StepFun 内容拒审(${status})：${text.slice(0, 160)}`))
            }
            return reject(new Error(`StepFun 5xx：HTTP ${status} ${text.slice(0, 200)}`))
          }
          if (status !== 200) {
            return reject(new Error(`HTTP ${status}：${text.slice(0, 200)}`))
          }
          try {
            const json = JSON.parse(text)
            const out = json?.choices?.[0]?.message?.content ?? ''
            if (!out) return reject(emptyContentError(json, 'StepFun'))
            resolve({ text: out, usage: json?.usage ?? null })
          } catch {
            reject(new Error(`响应非 JSON：${text.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时(60s)')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

/**
 * 小米 MiMo Token Plan：OpenAI 兼容 /v1/chat/completions，HTTPS 直连。
 * 2026-11-30 接入替代失效的 StepFun 订阅（HTTP 400 no active step plan subscription）。
 * Token Plan 中国集群专属 host + tp- 前缀 key；flash 模型性价比高，思考 token 单独计量。
 */
const MIMO_API_HOST = process.env.AI_REVIEW_MIMO_HOST || 'token-plan-cn.xiaomimimo.com'
const MIMO_CHAT_PATH = process.env.AI_REVIEW_MIMO_PATH || '/v1/chat/completions'

/** MiMo：OpenAI 兼容 /chat/completions，HTTPS 直连（外网环境，Token Plan 订阅） */
function mimoOnce({ system, user, maxTokens = MAX_TOKENS }: ChatOptions, model: string, apiKey: string): Promise<ChatResult> {
  const body = JSON.stringify({
    model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    stream: false
  })
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: MIMO_API_HOST,
        port: 443,
        method: 'POST',
        path: MIMO_CHAT_PATH,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: TIMEOUT_MS
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8')
          const status = res.statusCode || 0
          if (status === 401 || status === 403) {
            return reject(new LlmFatalError(`MiMo 拒绝(${status})，key/套餐/模型权限问题：${text.slice(0, 300)}`))
          }
          if (status === 429) {
            return reject(new Error(`MiMo 限流(429/套餐额度)：${text.slice(0, 200)}`))
          }
          if (status >= 500) {
            if (CONTENT_REJECTED_PATTERN.test(text)) {
              return reject(new LlmContentRejectedError(`MiMo 内容拒审(${status})：${text.slice(0, 160)}`))
            }
            return reject(new Error(`MiMo 5xx：HTTP ${status} ${text.slice(0, 200)}`))
          }
          if (status !== 200) {
            // 400 且提示 plan/subscription 失效 → 订阅问题，熔断整轮避免反复空跑
            if (/plan|subscription|quota/i.test(text)) {
              return reject(new LlmFatalError(`MiMo 套餐不可用(400)：${text.slice(0, 300)}`))
            }
            return reject(new Error(`HTTP ${status}：${text.slice(0, 200)}`))
          }
          try {
            const json = JSON.parse(text)
            const out = json?.choices?.[0]?.message?.content ?? ''
            if (!out) return reject(emptyContentError(json, 'MiMo'))
            resolve({ text: out, usage: json?.usage ?? null })
          } catch {
            reject(new Error(`响应非 JSON：${text.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时(60s)')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

/** LiteLLM 内网：Anthropic messages 协议走公司 HTTP 代理（公司内网环境） */
function litellmOnce({ system, user, maxTokens = MAX_TOKENS }: ChatOptions, model: string, apiKey: string): Promise<ChatResult> {
  const body = JSON.stringify({
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }]
  })
  return new Promise((resolve, reject) => {
    // http 明文目标走 HTTP 代理：请求行写绝对 URL，Host 指向真实网关
    const req = http.request(
      {
        host: PROXY_HOST,
        port: PROXY_PORT,
        method: 'POST',
        path: `http://${GATEWAY_HOST}:${GATEWAY_PORT}/v1/messages`,
        headers: {
          Host: `${GATEWAY_HOST}:${GATEWAY_PORT}`,
          'Content-Type': 'application/json',
          'x-api-key': apiKey || LITELLM_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: TIMEOUT_MS
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8')
          const status = res.statusCode || 0
          if (status === 403) {
            return reject(new LlmFatalError(`网关拒绝(403)，额度或模型权限问题：${text.slice(0, 300)}`))
          }
          if (status === 401) {
            return reject(new LlmFatalError(`鉴权失败(401)：${text.slice(0, 300)}`))
          }
          if (status >= 500) {
            if (CONTENT_REJECTED_PATTERN.test(text)) {
              return reject(new LlmContentRejectedError(`网关内容拒审(${status})：${text.slice(0, 160)}`))
            }
            return reject(new Error(`网关 5xx：HTTP ${status} ${text.slice(0, 200)}`))
          }
          if (status !== 200) {
            return reject(new Error(`HTTP ${status}：${text.slice(0, 200)}`))
          }
          try {
            const json = JSON.parse(text)
            const blocks = json?.content ?? []
            const out = blocks
              .filter((b: any) => b?.type === 'text')
              .map((b: any) => b?.text || '')
              .join('')
            if (!out) {
              const stop = json?.stop_reason || 'unknown'
              return reject(new Error(`网关响应无文本内容（stop_reason=${stop}）：${text.slice(0, 300)}`))
            }
            resolve({ text: out, usage: json?.usage ?? null })
          } catch {
            reject(new Error(`响应非 JSON：${text.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时(60s)')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

/** 智谱 GLM：OpenAI 兼容 /chat/completions，HTTPS 直连（外网环境；key 由 DB 供应商记录传入） */
function glmOnce({ system, user, maxTokens = MAX_TOKENS }: ChatOptions, model: string, apiKey: string): Promise<ChatResult> {
  if (!apiKey.trim()) {
    return Promise.reject(new LlmFatalError('未配置 GLM 密钥（管理后台「AI 供应商」页填入后即生效）'))
  }
  const body = JSON.stringify({
    model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    stream: false
  })
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: GLM_API_HOST,
        port: 443,
        method: 'POST',
        path: GLM_CHAT_PATH,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'Content-Length': Buffer.byteLength(body)
        },
        timeout: TIMEOUT_MS
      },
      (res) => {
        const chunks: Buffer[] = []
        res.on('data', (c: Buffer) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8')
          const status = res.statusCode || 0
          if (status === 401 || status === 403) {
            return reject(new LlmFatalError(`GLM 拒绝(${status})，key/额度/模型权限问题：${text.slice(0, 300)}`))
          }
          if (status === 429) {
            return reject(new Error(`GLM 限流(429)：${text.slice(0, 200)}`))
          }
          if (status >= 500) {
            if (CONTENT_REJECTED_PATTERN.test(text)) {
              return reject(new LlmContentRejectedError(`GLM 内容拒审(${status})：${text.slice(0, 160)}`))
            }
            return reject(new Error(`GLM 5xx：HTTP ${status} ${text.slice(0, 200)}`))
          }
          if (status !== 200) {
            return reject(new Error(`HTTP ${status}：${text.slice(0, 200)}`))
          }
          try {
            const json = JSON.parse(text)
            const out = json?.choices?.[0]?.message?.content ?? ''
            if (!out) return reject(emptyContentError(json, 'StepFun'))
            resolve({ text: out, usage: json?.usage ?? null })
          } catch {
            reject(new Error(`响应非 JSON：${text.slice(0, 300)}`))
          }
        })
      }
    )
    req.on('timeout', () => req.destroy(new Error('请求超时(60s)')))
    req.on('error', reject)
    req.write(body)
    req.end()
  })
}

// ---- 适配器注册表（新增通道 = 实现一个 chatOnce + 在此注册，不改任何分发逻辑）----
const ADAPTERS: Record<string, LlmAdapter> = {
  stepfun: {
    id: 'stepfun',
    label: 'StepFun（外网订阅）',
    defaultModel: 'step-3.7-flash',
    chatOnce: stepfunOnce
  },
  glm: {
    id: 'glm',
    label: '智谱 GLM（Token Plan）',
    defaultModel: 'glm-4.6',
    chatOnce: glmOnce
  },
  mimo: {
    id: 'mimo',
    label: '小米 MiMo（Token Plan）',
    defaultModel: 'mimo-v2.6-flash',
    chatOnce: mimoOnce
  },
  litellm: {
    id: 'litellm',
    label: '内网 LiteLLM 网关（模型走 AI_REVIEW_MODEL）',
    defaultModel: 'MiniMax-M3',
    chatOnce: litellmOnce
  },
  m3: {
    id: 'm3',
    label: '内网 MiniMax-M3（免费，锁定模型）',
    defaultModel: 'MiniMax-M3',
    lockedModel: 'MiniMax-M3',
    chatOnce: litellmOnce
  }
}

/** 可用标识符清单（调试展示/未知标识符报错提示用） */
export function listProviders(): Array<{ id: string; label: string; defaultModel: string }> {
  return Object.values(ADAPTERS).map(({ id, label, defaultModel }) => ({ id, label, defaultModel }))
}

/**
 * 解析可用通道（每次调用现读 DB：管理后台「AI 供应商」页改配置/切默认下一轮任务即生效，无需重启）
 * - 供应商记录与密钥存 cron_config（llmProviderConfigService，DB 单一数据源；env 仅作首次播种）
 * - providerOverride：工作流节点级通道覆盖（适配器标识符）——取该适配器对应启用中的供应商记录；
 *   留空走默认供应商（显式 default 优先，未设置时取第一个启用的）
 * - 未注册的适配器标识符 fail fast（列出可用值）
 */
export async function resolveChannel(providerOverride?: string): Promise<ResolvedChannel> {
  const { llmProviderConfigService } = await import('./llmProviderConfigService')
  const record = providerOverride?.trim()
    ? await llmProviderConfigService.getEnabledProviderByAdapter(providerOverride.trim())
    : await llmProviderConfigService.getDefaultProvider()
  if (!record) {
    throw new LlmFatalError(
      providerOverride?.trim()
        ? `LLM provider="${providerOverride}" 无启用中的供应商记录（管理后台「AI 供应商」页检查启停状态）`
        : '无可用 LLM 供应商（管理后台「AI 供应商」页至少启用一个并设默认）'
    )
  }
  const adapter = ADAPTERS[record.adapter]
  if (!adapter) {
    throw new LlmFatalError(`供应商「${record.name}」的适配器 "${record.adapter}" 未注册，可用标识符：${Object.keys(ADAPTERS).join(' / ')}`)
  }
  return { adapter, apiKey: record.apiKey }
}

/** 当前生效模型：lockedModel 锁定 > 适配器默认；AI_REVIEW_MODEL 仅为内网 litellm 通道专用键
 *  （网关背后多模型随网关配置）——直连通道（glm/stepfun）模型名与平台绑定，2026-10-06 起不再被
 *  该 env 覆盖（stepfun 时代残留值曾把 GLM 请求模型名污染成 step-3.7-flash，智谱侧必 404） */
export function currentModel(adapter: LlmAdapter): string {
  if (adapter.lockedModel) return adapter.lockedModel
  if (adapter.id === 'litellm' && process.env.AI_REVIEW_MODEL?.trim()) {
    return process.env.AI_REVIEW_MODEL.trim()
  }
  return adapter.defaultModel
}

/** 思考模型非流式：大合集树推理+输出可达数分钟（2026-10-06 GLM coding 端点 46 部合集 60s 实测超时） */
const TIMEOUT_MS = 240_000
/** 审查调用预算：推理模型（推理与答案共享预算），大合集 works 逐条推理极长——
 *  2026-10-06 实测 46 部合集树 step-3.7-flash 思考吃满 8000 预算 content 恒空（finish_reason=length），
 *  同树 20000 预算跑通（思考 25048 字+答案 15625 字）；glm-4.6 输出上限 128k，32768 双保险 */
const MAX_TOKENS = 32768
/** 探活专用预算（预算过小会被推理耗尽导致 content 为空） */
const PROBE_MAX_TOKENS = 512

/** 按标识符纯查找适配器（不读 DB；节点物料/调试展示用）；未注册 fail fast */
export function getAdapterById(provider: string): LlmAdapter {
  const adapter = ADAPTERS[provider.trim()]
  if (!adapter) {
    throw new LlmFatalError(`未知 LLM provider="${provider}"，可用标识符：${Object.keys(ADAPTERS).join(' / ')}`)
  }
  return adapter
}

/** 单次对话（含网络/5xx 一次重试；适配器分发与解析的完整封装） */
export async function chat(options: ChatOptions): Promise<ChatResult> {
  const run = async () => {
    const channel = await resolveChannel(options.provider)
    const result = await channel.adapter.chatOnce(options, currentModel(channel.adapter), channel.apiKey)
    // T2-12 用量台账（失败静默不阻塞主链路）
    await recordUsageSafe(channel.adapter.id, result.usage)
    return result
  }
  try {
    return await run()
  } catch (e: any) {
    if (e instanceof LlmFatalError || e instanceof LlmContentRejectedError) throw e
    // 网络/5xx/超时抖动：短暂等待后重试一次（内容拒审不重试——再送也是拒）
    await sleep(2500)
    return await run()
  }
}

/** 启动探活：发一个最小请求确认「全链路」可用（stepfun=HTTPS 直连；litellm/m3=代理→网关→模型） */
export async function pingGateway(): Promise<void> {
  const { text } = await chat({ system: 'You are a health probe.', user: 'Reply with just OK', maxTokens: PROBE_MAX_TOKENS })
  if (!text.trim().toUpperCase().includes('OK')) {
    throw new Error(`网关探活返回异常：${text.slice(0, 100)}`)
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

// ---- 流式对话（2026-10-19 工作流平台：llm_delta 逐字推送）----
// 能力边界：stepfun/glm 为 OpenAI 兼容 SSE，真流式；litellm/m3 是 Anthropic 协议网关，
// chatStream 直接复用非流式实现、整段一次性回调（协议差异明示，非静默降级）。流式不重试。

/** OpenAI 兼容 SSE 解析：处理 delta 跨 chunk 边界（buffer 按行切分）/ [DONE] / 注释空行 */
export async function openAiCompatibleStream(
  label: string,
  url: string,
  headers: Record<string, string>,
  payload: Record<string, any>,
  onDelta: (delta: string) => void
): Promise<ChatResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ ...payload, stream: true }),
      signal: controller.signal
    })
    // 非 2xx 先把 body 读成文本做错误分类；2xx 不得预读（body 要交给 reader 流式解析）
    if (!res.ok) {
      const errText = await res.text().catch(() => '')
      if (res.status === 401 || res.status === 403) {
        throw new LlmFatalError(`${label} 流式拒绝(${res.status})，key/额度/模型权限问题：${errText.slice(0, 300)}`)
      }
      if (CONTENT_REJECTED_PATTERN.test(errText)) throw new LlmContentRejectedError(`${label} 流式内容拒审：${errText.slice(0, 160)}`)
      throw new Error(`${label} 流式请求失败 HTTP ${res.status}：${errText.slice(0, 200)}`)
    }
    if (!res.body) throw new Error(`${label} 流式响应无 body`)
    // SSE 真流式：ReadableStream reader 逐 chunk 喂行缓冲（delta 跨 chunk 边界由行缓冲兜住）
    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''
    let full = ''
    let usage: any = null
    const consumeLine = (rawLine: string): 'done' | void => {
      const line = rawLine.trim()
      if (!line || !line.startsWith('data:')) return
      const data = line.slice(5).trim()
      if (data === '[DONE]') return 'done'
      try {
        const json = JSON.parse(data)
        const delta: string = json?.choices?.[0]?.delta?.content || json?.choices?.[0]?.message?.content || ''
        if (delta) {
          full += delta
          onDelta(delta)
        }
        if (json?.usage) usage = json.usage
      } catch {
        // 单行非 JSON（keep-alive 注释等）跳过——SSE 协议允许注释行
      }
    }
    let doneSeen = false
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (consumeLine(line) === 'done') {
          doneSeen = true
          break
        }
      }
      if (doneSeen) break
    }
    if (!doneSeen && buffer) consumeLine(buffer)
    // 空流校验统一在退出后（含 [DONE] 但无内容的场景）
    if (!full) throw emptyContentError({ choices: [{ finish_reason: 'stream-empty' }] }, label)
    return { text: full, usage }
  } catch (e: any) {
    if (controller.signal.aborted) throw new Error(`${label} 流式请求超时(TIMEOUT_MS)`)
    throw e
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 流式单次对话（无重试——流中断属网络异常，重放会产生已推送的重复 delta）。
 * llm 节点统一入口：OpenAI 兼容通道走真流式，Anthropic 网关通道整段回调。
 */
export async function chatStream(options: ChatOptions, onDelta: (delta: string) => void): Promise<ChatResult> {
  const channel = await resolveChannel(options.provider)
  const { adapter, apiKey } = channel
  const model = currentModel(adapter)
  if (adapter.id === 'stepfun') {
    return openAiCompatibleStream(
      'StepFun',
      `https://${STEPFUN_API_HOST}${STEPFUN_CHAT_PATH}`,
      { Authorization: `Bearer ${apiKey}` },
      { model, max_tokens: options.maxTokens ?? MAX_TOKENS, messages: [{ role: 'system', content: options.system }, { role: 'user', content: options.user }] },
      onDelta
    )
  }
  if (adapter.id === 'glm') {
    return openAiCompatibleStream(
      'GLM',
      `https://${GLM_API_HOST}${GLM_CHAT_PATH}`,
      { Authorization: `Bearer ${apiKey}` },
      { model, max_tokens: options.maxTokens ?? MAX_TOKENS, messages: [{ role: 'system', content: options.system }, { role: 'user', content: options.user }] },
      onDelta
    )
  }
  const result = await adapter.chatOnce(options, model, apiKey)
  onDelta(result.text)
  return result
}
