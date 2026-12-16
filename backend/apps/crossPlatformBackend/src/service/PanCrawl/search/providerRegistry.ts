import type { PanCrawlSearchProvider } from './types'
import { SerpApiProvider } from './serpApiProvider'
import { BochaApiProvider } from './bochaApiProvider'
import { DuckDuckGoProvider } from './duckDuckGoProvider'
import { BingProvider } from './bingProvider'
import { UapiProvider, type UapiProviderOptions } from './uapiProvider'
import { BaiduAiSearchProvider } from './baiduAiSearchProvider'
import { TgChannelProvider, type TgChannelProviderOptions } from './tgChannelProvider'

export type ProviderType = 'serpapi' | 'bocha' | 'duckduckgo' | 'bing' | 'uapi' | 'baiduAiSearch' | 'tgChannel'

export interface ProviderConfig {
  id: string
  name: string
  type: ProviderType
  isEnabled: boolean
  isDefault: boolean
  priority: number
  config: Record<string, any>
  /** 是否内置 provider（不可删除） */
  isBuiltIn?: boolean
}

export interface ProviderRegistryItem {
  id: string
  name: string
  type: ProviderType
  isEnabled: boolean
  isDefault: boolean
  priority: number
  provider: PanCrawlSearchProvider
  config: Record<string, any>
}

export class ProviderRegistry {
  private providers: Map<string, ProviderRegistryItem> = new Map()

  register(config: ProviderConfig): void {
    const provider = this.createProvider(config.type, config.config)
    this.providers.set(config.id, {
      ...config,
      provider
    })
  }

  unregister(id: string): void {
    this.providers.delete(id)
  }

  get(id: string): ProviderRegistryItem | undefined {
    return this.providers.get(id)
  }

  getDefault(): ProviderRegistryItem | undefined {
    for (const provider of this.providers.values()) {
      if (provider.isDefault && provider.isEnabled) {
        return provider
      }
    }
    // 如果没有默认的，返回第一个启用的
    for (const provider of this.providers.values()) {
      if (provider.isEnabled) {
        return provider
      }
    }
    return undefined
  }

  getEnabled(): ProviderRegistryItem[] {
    return Array.from(this.providers.values())
      .filter(p => p.isEnabled)
      .sort((a, b) => a.priority - b.priority)
  }

  getAll(): ProviderRegistryItem[] {
    return Array.from(this.providers.values())
      .sort((a, b) => a.priority - b.priority)
  }

  private createProvider(type: ProviderType, config: Record<string, any>): PanCrawlSearchProvider {
    switch (type) {
      case 'serpapi':
        return new SerpApiProvider(config)
      case 'bocha':
        return new BochaApiProvider(config)
      case 'duckduckgo':
        return new DuckDuckGoProvider(config)
      case 'bing':
        return new BingProvider(config)
      case 'uapi':
        return new UapiProvider(config as UapiProviderOptions)
      case 'baiduAiSearch':
        return new BaiduAiSearchProvider(config)
      case 'tgChannel':
        return new TgChannelProvider(config as TgChannelProviderOptions)
      default:
        throw new Error(`Unknown provider type: ${type}`)
    }
  }
}

// 单例实例
export const providerRegistry = new ProviderRegistry()