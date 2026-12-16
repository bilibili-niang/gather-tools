/**
 * LLM 供应商配置服务（cron_config 单一数据源）
 *
 * 范式照抄 PanCrawl/search/providerConfigService（2026-11-09）：
 * - providers 数组存 KV `llm_providers`，默认供应商 id 存 KV `llm_default_provider`
 * - 内置 5 条按 llmClient 适配器注册表种子（stepfun/glm/mimo/litellm/m3），key 首次从 env 播种
 * - env 播种后即弃：运行时只认 DB（可变配置单一数据源铁律，禁止 env→DB 多级兜底）
 * - key 落库，接口返回统一脱敏（maskApiKey）
 */
import CronConfigRepository from '@/repository/CronConfigRepository'
import { listProviders } from './llmClient'
import { error as logError } from '@/config/log4j'

const CONFIG_KEY_PROVIDERS = 'llm_providers'
const CONFIG_KEY_DEFAULT = 'llm_default_provider'

export interface LlmProviderRecord {
  /** 与 adapter 同值（一条适配器通道一条记录，内置固定 5 条不可增删） */
  id: string
  name: string
  /** llmClient 适配器标识符（stepfun/glm/litellm/m3） */
  adapter: string
  /** 通道密钥（明文落库私有库，接口返回脱敏） */
  apiKey: string
  isEnabled: boolean
  isDefault: boolean
  isBuiltIn: boolean
}

/** 接口入参：name/apiKey/isEnabled/isDefault 可改，adapter 内置不可改 */
export interface LlmProviderInput {
  name?: string
  adapter?: string
  apiKey?: string
  isEnabled?: boolean
  isDefault?: boolean
}

/** 首次播种时从 env 读各通道 key（种子后 env 即弃） */
function seedKeyFromEnv(adapter: string): string {
  if (adapter === 'glm') return process.env.AI_REVIEW_GLM_KEY || ''
  if (adapter === 'stepfun') return process.env.AI_REVIEW_STEPFUN_KEY || ''
  if (adapter === 'mimo') return process.env.AI_REVIEW_MIMO_KEY || ''
  if (adapter === 'litellm' || adapter === 'm3') return process.env.AI_REVIEW_API_KEY || ''
  return ''
}

/** key 脱敏：非空遮成 ******（照抄 SearchProviderController.maskProvider 范式） */
export function maskApiKey(apiKey: string | undefined): string {
  return apiKey ? '******' : ''
}

function _maskRecord(record: LlmProviderRecord): LlmProviderRecord {
  return { ...record, apiKey: maskApiKey(record.apiKey) }
}

export class LlmProviderConfigService {
  private configRepo = new CronConfigRepository()

  /** 启动初始化：DB 无供应商记录时按适配器注册表 + env key 播种（幂等，重复调用不覆盖） */
  async initialize(): Promise<void> {
    const existing = await this.getProviders()
    if (existing.length > 0) return

    // 默认跟随 env AI_REVIEW_PROVIDER 现值（env 中在册的通道），不在册则回落 glm（与当前 .env 一致）
    const envProvider = process.env.AI_REVIEW_PROVIDER?.trim()
    const knownAdapters = listProviders().map((s) => s.id)
    const seedDefault = envProvider && knownAdapters.includes(envProvider) ? envProvider : 'glm'

    const seeded: LlmProviderRecord[] = listProviders().map((spec) => ({
      id: spec.id,
      name: spec.label,
      adapter: spec.id,
      apiKey: seedKeyFromEnv(spec.id),
      isEnabled: true,
      isDefault: spec.id === seedDefault,
      isBuiltIn: true
    }))
    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, seeded, 'LLM 供应商配置')
    await this.configRepo.setJson(CONFIG_KEY_DEFAULT, seedDefault, '默认 LLM 供应商 ID')
    logError('[LlmProviderConfig] 已按适配器注册表播种内置供应商（env key 首次入库，此后 DB 为单一数据源）')
  }

  async getProviders(): Promise<LlmProviderRecord[]> {
    return this.configRepo.getJson<LlmProviderRecord[]>(CONFIG_KEY_PROVIDERS, [])
  }

  async getProvider(id: string): Promise<LlmProviderRecord | undefined> {
    return (await this.getProviders()).find((p) => p.id === id)
  }

  /** 默认供应商：显式 default 优先；未设置时取第一个启用的 */
  async getDefaultProvider(): Promise<LlmProviderRecord | undefined> {
    const defaultId = await this.configRepo.getJson<string | null>(CONFIG_KEY_DEFAULT, null)
    const providers = await this.getProviders()
    if (defaultId) {
      const hit = providers.find((p) => p.id === defaultId && p.isEnabled)
      if (hit) return hit
    }
    return providers.find((p) => p.isEnabled)
  }

  /** 节点级通道覆盖解析：按适配器标识符取启用中的记录（不要求是默认） */
  async getEnabledProviderByAdapter(adapter: string): Promise<LlmProviderRecord | undefined> {
    return (await this.getProviders()).find((p) => p.adapter === adapter && p.isEnabled)
  }

  async updateProvider(id: string, input: LlmProviderInput): Promise<LlmProviderRecord> {
    const providers = await this.getProviders()
    const index = providers.findIndex((p) => p.id === id)
    if (index === -1) {
      throw new Error(`LLM 供应商 ${id} 不存在`)
    }
    // 内置固定 5 条：adapter/id 不可改（通道语义由适配器注册表锁定），name/apiKey/启停/默认可改
    if (input.adapter && input.adapter !== providers[index].adapter) {
      throw new Error('内置供应商的通道（adapter）不可修改')
    }

    const updated: LlmProviderRecord = {
      ...providers[index],
      name: input.name?.trim() || providers[index].name,
      apiKey: input.apiKey !== undefined ? input.apiKey.trim() : providers[index].apiKey,
      isEnabled: input.isEnabled ?? providers[index].isEnabled,
      isDefault: input.isDefault ?? providers[index].isDefault
    }

    if (updated.isDefault) {
      await this.setDefaultProviderId(id)
      updated.isDefault = true
    }

    providers[index] = updated
    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, providers, 'LLM 供应商配置')
    return updated
  }

  async setDefaultProviderId(id: string | null): Promise<void> {
    await this.configRepo.setJson(CONFIG_KEY_DEFAULT, id, '默认 LLM 供应商 ID')
  }

  async setDefaultProvider(id: string): Promise<void> {
    const provider = await this.getProvider(id)
    if (!provider) {
      throw new Error(`LLM 供应商 ${id} 不存在`)
    }
    if (!provider.isEnabled) {
      throw new Error('禁用中的供应商不能设为默认')
    }
    await this.setDefaultProviderId(id)
    // isDefault 落到记录上（列表页展示「默认」标签用）
    const providers = await this.getProviders()
    for (const p of providers) {
      p.isDefault = p.id === id
    }
    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, providers, 'LLM 供应商配置')
  }

  async toggleProvider(id: string, isEnabled: boolean): Promise<LlmProviderRecord> {
    const updated = await this.updateProvider(id, { isEnabled })
    // 默认供应商被禁用 → 清默认（下次调用取第一个启用的）
    const defaultId = await this.configRepo.getJson<string | null>(CONFIG_KEY_DEFAULT, null)
    if (!isEnabled && defaultId === id) {
      await this.setDefaultProviderId(null)
    }
    return updated
  }

  /** 掩码提交：前端回传 ****** 时保留原 key 不覆盖 */
  normalizeApiKey(submitted: string | undefined, current: string | undefined): string | undefined {
    if (submitted === undefined) return undefined
    if (submitted === '******') return current
    return submitted
  }

  /** 连通性测试：用该供应商通道发一次最小对话（复用 llmClient chat 的重试与错误分类） */
  async testProvider(id: string, chatFn: (adapterId: string, apiKey: string) => Promise<string>): Promise<{ success: boolean; message: string }> {
    const provider = await this.getProvider(id)
    if (!provider) {
      return { success: false, message: '供应商不存在' }
    }
    if (!provider.isEnabled) {
      return { success: false, message: '供应商已禁用，启用后再测试' }
    }
    try {
      const text = await chatFn(provider.adapter, provider.apiKey)
      return { success: true, message: `测试成功（${provider.name}）：${text.slice(0, 60)}` }
    } catch (e: any) {
      return { success: false, message: `测试失败：${e?.message || '未知错误'}` }
    }
  }
}

export const llmProviderConfigService = new LlmProviderConfigService()
