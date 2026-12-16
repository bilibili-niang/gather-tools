import CronConfigRepository from '@/repository/CronConfigRepository'
import { providerRegistry, type ProviderConfig, type ProviderType } from './providerRegistry'
import { error as logError } from '@/config/log4j'

export type { ProviderConfig }
import { BUILT_IN_PROVIDERS, BUILT_IN_BY_TYPE } from './builtInProviders'

const CONFIG_KEY_PROVIDERS = 'pan_crawl_search_providers'
const CONFIG_KEY_DEFAULT = 'pan_crawl_default_provider'

export interface ProviderConfigInput {
  id?: string
  name: string
  type: ProviderType
  isEnabled?: boolean
  isDefault?: boolean
  priority?: number
  config: Record<string, any>
}

export class ProviderConfigService {
  private configRepo = new CronConfigRepository()

  async initialize(): Promise<void> {
    // 1. 确保内置 provider 在 DB 中存在（DB 缺失则幂等插入）
    await this.ensureBuiltInProviders()

    const providers = await this.getProviders()
    const defaultProviderId = await this.getDefaultProviderId()

    // 注册所有启用的提供者
    for (const provider of providers) {
      if (provider.isEnabled) {
        try {
          providerRegistry.register({
            ...provider,
            isDefault: provider.id === defaultProviderId
          })
        } catch (e: any) {
          // 配置非法（如 apiKey 缺失）只跳过该 provider，绝不炸启动链——
          // 运行时无可用 provider 时 getSearchProvider 有明确报错兜底（2026-09-10 实测 key 缺失致 main.ts 崩溃）
          logError(`[ProviderConfig] provider「${provider.name}」注册失败，已跳过: ${e?.message}`)
        }
      }
    }
  }

  /**
   * 启动时确保 BUILT_IN_PROVIDERS 全部在 DB 存在
   * 已存在的跳过；缺失的按 defaultConfig 插入
   */
  async ensureBuiltInProviders(): Promise<void> {
    const existing = await this.getProviders()
    const existingTypes = new Set(existing.map(p => p.type))
    let dirty = false
    const merged = [...existing]
    for (const spec of BUILT_IN_PROVIDERS) {
      if (existingTypes.has(spec.type)) {
        // 已存在：标记 isBuiltIn=true（兼容旧记录）
        const idx = merged.findIndex(p => p.type === spec.type)
        if (idx >= 0 && !merged[idx].isBuiltIn) {
          merged[idx] = { ...merged[idx], isBuiltIn: true }
          dirty = true
        }
        continue
      }
      // 缺失 → 插入
      merged.push({
        id: `${spec.type}_builtin`,
        name: spec.name,
        type: spec.type,
        isEnabled: spec.isEnabled,
        isDefault: false,
        priority: spec.priority,
        config: spec.defaultConfig,
        isBuiltIn: true
      })
      dirty = true
    }
    if (dirty) {
      await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, merged, '网盘爬取搜索接口配置')
    }
  }

  async getProviders(): Promise<ProviderConfig[]> {
    return this.configRepo.getJson<ProviderConfig[]>(CONFIG_KEY_PROVIDERS, [])
  }

  async getProvider(id: string): Promise<ProviderConfig | undefined> {
    const providers = await this.getProviders()
    return providers.find(p => p.id === id)
  }

  async getDefaultProviderId(): Promise<string | null> {
    return this.configRepo.getJson<string | null>(CONFIG_KEY_DEFAULT, null)
  }

  async getDefaultProvider(): Promise<ProviderConfig | undefined> {
    const defaultId = await this.getDefaultProviderId()
    if (defaultId) {
      return this.getProvider(defaultId)
    }
    // 如果没有设置默认，返回第一个启用的
    const providers = await this.getProviders()
    return providers.find(p => p.isEnabled)
  }

  async addProvider(input: ProviderConfigInput): Promise<ProviderConfig> {
    const providers = await this.getProviders()

    // 拒绝新建内置 type 的 provider（避免与内置重复）
    if (BUILT_IN_BY_TYPE.has(input.type)) {
      throw new Error(`内置 provider 类型 "${input.type}" 不能新增，可通过编辑内置条目调整配置`)
    }

    // 生成ID
    const id = input.id || `${input.type}_${Date.now()}`

    // 检查ID是否已存在
    if (providers.some(p => p.id === id)) {
      throw new Error(`Provider with id ${id} already exists`)
    }

    const newProvider: ProviderConfig = {
      id,
      name: input.name,
      type: input.type,
      isEnabled: input.isEnabled ?? true,
      isDefault: input.isDefault ?? false,
      priority: input.priority ?? providers.length,
      config: input.config
    }

    // 如果设置为默认，取消其他默认
    if (newProvider.isDefault) {
      await this.setDefaultProviderId(id)
    }

    providers.push(newProvider)
    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, providers, '网盘爬取搜索接口配置')
    
    // 如果启用，注册到注册表
    if (newProvider.isEnabled) {
      providerRegistry.register(newProvider)
    }

    return newProvider
  }

  async updateProvider(id: string, input: Partial<ProviderConfigInput>): Promise<ProviderConfig> {
    const providers = await this.getProviders()
    const index = providers.findIndex(p => p.id === id)

    if (index === -1) {
      throw new Error(`Provider with id ${id} not found`)
    }

    // 内置 provider 不允许改 type（避免变成非内置类型）
    if (input.type && input.type !== providers[index].type) {
      throw new Error(`内置 provider 类型不可修改`)
    }

    const updatedProvider = {
      ...providers[index],
      ...input,
      id, // 确保ID不变
      isBuiltIn: providers[index].isBuiltIn ?? BUILT_IN_BY_TYPE.has(providers[index].type)
    }

    // 如果设置为默认，取消其他默认
    if (updatedProvider.isDefault) {
      await this.setDefaultProviderId(id)
    }

    providers[index] = updatedProvider
    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, providers, '网盘爬取搜索接口配置')
    
    // 更新注册表
    providerRegistry.unregister(id)
    if (updatedProvider.isEnabled) {
      providerRegistry.register(updatedProvider)
    }

    return updatedProvider
  }

  async deleteProvider(id: string): Promise<void> {
    const providers = await this.getProviders()
    const target = providers.find(p => p.id === id)

    if (!target) {
      throw new Error(`Provider with id ${id} not found`)
    }

    // 内置 provider 不可删除
    if (target.isBuiltIn || BUILT_IN_BY_TYPE.has(target.type)) {
      throw new Error(`内置 provider "${target.name}" 不可删除（可编辑配置或禁用）`)
    }

    const filtered = providers.filter(p => p.id !== id)

    await this.configRepo.setJson(CONFIG_KEY_PROVIDERS, filtered, '网盘爬取搜索接口配置')

    // 从注册表移除
    providerRegistry.unregister(id)
    
    // 如果删除的是默认提供者，清除默认设置
    const defaultId = await this.getDefaultProviderId()
    if (defaultId === id) {
      await this.setDefaultProviderId(null)
    }
  }

  async setDefaultProviderId(id: string | null): Promise<void> {
    await this.configRepo.setJson(CONFIG_KEY_DEFAULT, id, '默认搜索接口ID')
  }

  async setDefaultProvider(id: string): Promise<void> {
    const provider = await this.getProvider(id)
    if (!provider) {
      throw new Error(`Provider with id ${id} not found`)
    }
    
    // 更新提供者的isDefault状态
    await this.updateProvider(id, { isDefault: true })
    
    // 取消其他提供者的默认状态
    const providers = await this.getProviders()
    for (const p of providers) {
      if (p.id !== id && p.isDefault) {
        await this.updateProvider(p.id, { isDefault: false })
      }
    }
  }

  async toggleProvider(id: string, isEnabled: boolean): Promise<ProviderConfig> {
    return this.updateProvider(id, { isEnabled })
  }

  async testProvider(id: string): Promise<{ success: boolean; message: string }> {
    const provider = providerRegistry.get(id)
    if (!provider) {
      return { success: false, message: '提供者未注册或未启用' }
    }

    try {
      // 使用一个简单的测试查询
      const result = await provider.provider.search('test', 1)
      return { 
        success: true, 
        message: `测试成功，返回 ${result.results.length} 条结果` 
      }
    } catch (error: any) {
      return { 
        success: false, 
        message: `测试失败: ${error.message}` 
      }
    }
  }
}

// 单例实例
export const providerConfigService = new ProviderConfigService()