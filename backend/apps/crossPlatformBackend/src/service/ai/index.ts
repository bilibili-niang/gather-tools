/**
 * 简历 AI 概要生成（service 层）
 *
 * Story: ENG-104（2026-11-19 重写）
 *
 * 原实现是 env AI_PROVIDER 驱动的 Provider 抽象，但唯一实现 MockAiSummaryProvider
 * 根本不调 AI——只把「标题 + data 里首个文本字段」拼起来截断到 200 字，公开页概要
 * 恒为一两行（实测 22 字）。抽象层与 Mock 一并删除。
 *
 * 现直接复用 llmClient.chat()：
 *   - 不传 provider → resolveChannel() 每次现读 DB 默认供应商
 *     （管理后台「AI 供应商」页设置，切换/换密钥无需改代码、无需重启）
 *   - 重试、用量台账、超时全部由 chat 统一处理
 *
 * 缓存：key 含 updatedAt（简历一改即换 key，天然失效），FIFO 封顶防膨胀；
 * 另有 in-flight 去重——公开页并发展开共享同一次生成，不重复烧额度。
 */

import { chat } from '@/service/Llm/llmClient'

/** glm-4.6 思考模型推理与答案共享预算，与 resume-ai/polish 同口径 */
const SUMMARY_MAX_TOKENS = 4096

const SYSTEM_PROMPT =
  '你是资深简历顾问与招聘官。你只基于给定的简历数据生成客观、精炼的中文概要，' +
  '只陈述简历中已有的事实，不编造、不夸大、不评价人格特质。'

const buildUserPrompt = (title: string, data: string) =>
  `请为下面这份简历生成概要。\n\n简历标题：${title}\n\n简历数据（JSON）：\n${data}\n\n` +
  '要求：\n' +
  '- 300~450 字，中文\n' +
  '- 覆盖：专业定位与从业年限、核心技术栈、工作经历亮点、代表性项目\n' +
  '- 分 2~3 段，段落之间空一行\n' +
  '- 只输出概要正文，不要标题、不要 Markdown 标记、不要任何解释或前后缀'

/** 概要缓存：key = `${id}:${updatedAt}`，内容寻址，改简历即自然失效 */
const cache = new Map<string, string>()
const CACHE_MAX = 200

/** 同 key 并发请求共享同一次 LLM 调用（否则 N 个访客同时展开 = N 次额度消耗） */
const inflight = new Map<string, Promise<string>>()

export interface ResumeSummaryInput {
  id: string
  /** 用于缓存失效：简历更新后 key 变化，自动重新生成 */
  updatedAt: unknown
  title: string
  /** 简历 data 列（JSON 文本），原样喂给 LLM */
  data: string
}

/**
 * 生成简历概要（缓存命中直接返回）
 * @returns 概要正文
 * @throws LLM 通道不可用 / 无默认供应商 / AI 未返回内容
 */
export async function generateResumeSummary(input: ResumeSummaryInput): Promise<string> {
  const key = `${input.id}:${input.updatedAt}`
  const cached = cache.get(key)
  if (cached) return cached

  const pending = inflight.get(key)
  if (pending) return pending

  const task = (async () => {
    const { text } = await chat({
      system: SYSTEM_PROMPT,
      user: buildUserPrompt(input.title, input.data),
      maxTokens: SUMMARY_MAX_TOKENS
    })
    const summary = text.trim()
    if (!summary) throw new Error('AI 未返回内容')
    if (!cache.has(key) && cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, summary)
    return summary
  })()

  inflight.set(key, task)
  try {
    return await task
  } finally {
    inflight.delete(key)
  }
}
