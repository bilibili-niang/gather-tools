/**
 * LLM 用量台账（T2-12，.docs/11-12/市场情报研判深化需求.md）
 *
 * llmClient chat 成功出口挂钩：cron_config `llm_usage:{date}` 当日键累加
 * （calls/promptTokens/completionTokens/totalTokens/costEstimate，键内日期自然滚动）。
 * 费用为**估算**：cron_config `llm_price` 可覆盖单价（元/千 tokens），缺省常数——不精确计费（需求 §7.4）。
 * 台账失败静默（log error 不抛）——统计挂件不能阻塞 LLM 主链路。
 */
import { error } from '@/config/log4j'
import CronConfigRepository from '@/repository/CronConfigRepository'

interface UsageBucket {
  calls: number
  promptTokens: number
  completionTokens: number
  totalTokens: number
  costEstimate: number
  byProvider: Record<string, { calls: number; totalTokens: number }>
}

const repo = new CronConfigRepository()

const todayBeijing = (): string => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)

/** 单价（元/千 tokens）：cron_config llm_price 覆盖，缺省常数估算 */
async function pricePer1k(): Promise<number> {
  const cfg = await repo.getJson<{ defaultPer1kTokens?: number }>('llm_price', {})
  return cfg.defaultPer1kTokens ?? 0.002
}

const emptyBucket = (): UsageBucket => ({
  calls: 0,
  promptTokens: 0,
  completionTokens: 0,
  totalTokens: 0,
  costEstimate: 0,
  byProvider: {}
})

/** chat 成功出口调用：解析 usage 累加当日键；任何异常只记日志 */
export async function recordUsageSafe(adapterId: string, usage: any): Promise<void> {
  try {
    const prompt = Number(usage?.prompt_tokens) || 0
    const completion = Number(usage?.completion_tokens) || 0
    const total = Number(usage?.total_tokens) || prompt + completion
    const key = `llm_usage:${todayBeijing()}`
    const bucket = (await repo.getJson<UsageBucket>(key, emptyBucket())) ?? emptyBucket()

    bucket.calls += 1
    bucket.promptTokens += prompt
    bucket.completionTokens += completion
    bucket.totalTokens += total
    const price = await pricePer1k()
    bucket.costEstimate = Math.round((bucket.costEstimate + (total / 1000) * price) * 10000) / 10000
    const p = bucket.byProvider[adapterId] ?? { calls: 0, totalTokens: 0 }
    p.calls += 1
    p.totalTokens += total
    bucket.byProvider[adapterId] = p

    await repo.setJson(key, bucket, `LLM 用量台账 ${todayBeijing()}（估算值）`)
  } catch (e: unknown) {
    error(`[llmUsage] 用量台账写入失败：${e instanceof Error ? e.message : String(e)}`)
  }
}

/** 今日用量读取（settings 页卡片/接口） */
export async function getTodayUsage(): Promise<UsageBucket & { date: string }> {
  const date = todayBeijing()
  const bucket = (await repo.getJson<UsageBucket>(`llm_usage:${date}`, emptyBucket())) ?? emptyBucket()
  return { date, ...bucket }
}
