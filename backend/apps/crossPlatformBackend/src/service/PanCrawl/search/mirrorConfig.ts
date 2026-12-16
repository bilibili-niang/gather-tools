/**
 * TG 镜像基址配置解析（P0-1 fail fast，方案 §1.3）
 *
 * 单一数据源：cron_config `telegramChannelMirror`。
 * 缺失 / 非法一律 BusinessError，取消静默回退到 https://t.me——
 * 静默回退会把配置错误伪装成网络故障，违反 §15「1 就是 1」。
 * dev 环境需显式写入 cron_config `telegramChannelMirror = "https://t.me"`。
 */
import { BusinessError } from '@behind/utils'
import CronConfigRepository from '@/repository/CronConfigRepository'

export const MIRROR_CONFIG_KEY = 'telegramChannelMirror'
/** dev 显式配置推荐值；仅为配置指引，绝不再作为隐式 fallback */
export const MIRROR_DEV_VALUE = 'https://t.me'

/** getJson 的缺失哨兵：配置不存在或 JSON 解析失败时原样返回，供 fail fast 判定 */
const MISSING = Symbol('mirror-missing')

/**
 * 纯校验：只接受 https:// 且 host 为 t.me（官方）或 *.fight4beauty.com（反代）。
 * 返回去尾斜杠的基址；非法值一律 BusinessError(500)，错误信息不含密钥。
 */
export function validateMirrorBase(raw: unknown): string {
  const fail = (reason: string): never => {
    throw new BusinessError(
      `TG 镜像基址配置非法（${reason}）：请在 cron_config 显式配置 \`${MIRROR_CONFIG_KEY}\`` +
        `（dev 可设 ${MIRROR_DEV_VALUE}，生产设反代基址）。已取消静默回退，避免配置错误被误判为网络故障。`,
      500
    )
  }
  if (typeof raw !== 'string' || !raw.trim()) return fail('缺失或不是字符串')
  const base = raw.trim()
  let url: URL
  try {
    url = new URL(base)
  } catch {
    return fail('不是合法 URL')
  }
  if (url.protocol !== 'https:') return fail(`协议必须是 https（实际 ${url.protocol}）`)
  const host = url.hostname.toLowerCase()
  if (host !== 't.me' && !host.endsWith('.fight4beauty.com')) {
    return fail(`域名必须是 t.me 或 *.fight4beauty.com（实际 ${host}）`)
  }
  // 基址只允许 origin（协议+主机+端口），不许带 path/query/hash——否则 provider 拼 /s/<channel> 会路径错位、
  // 且签名 path 与实际请求不一致（Worker 验签失败）
  if (url.pathname !== '/' || url.search || url.hash) return fail('基址不能带 path/query/hash')
  return url.origin
}

/** 从 cron_config 读取并校验镜像基址；缺失/非法直接抛 BusinessError（无回退） */
export async function loadMirrorBase(repo: CronConfigRepository = new CronConfigRepository()): Promise<string> {
  const raw = await repo.getJson<string | typeof MISSING>(MIRROR_CONFIG_KEY, MISSING as any)
  return validateMirrorBase(raw)
}
