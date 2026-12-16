import { BaseRepository } from './BaseRepository'
import CronConfig from '@/schema/cron/CronConfig'

/**
 * 定时任务系统配置 Repository（key-value，value 为 JSON 字符串）
 */
export default class CronConfigRepository extends BaseRepository<CronConfig> {
  constructor() {
    super(CronConfig)
  }

  async findByKey(configKey: string) {
    return this.model.findOne({ where: { configKey } as any })
  }

  /** 读取并解析 JSON 值，解析失败或不存在时返回默认值 */
  async getJson<T>(configKey: string, defaultValue: T): Promise<T> {
    const row = await this.findByKey(configKey)
    if (!row || !(row as any).configValue) return defaultValue
    try {
      return JSON.parse((row as any).configValue) as T
    } catch {
      return defaultValue
    }
  }

  /** upsert 一个 JSON 配置项 */
  async setJson(configKey: string, value: unknown, description?: string) {
    const row = await this.findByKey(configKey)
    const configValue = JSON.stringify(value)
    if (row) {
      await this.model.update({ configValue, description: description ?? (row as any).description }, { where: { configKey } as any })
      return this.findByKey(configKey)
    }
    return this.model.create({ configKey, configValue, description: description ?? null } as any)
  }
}
