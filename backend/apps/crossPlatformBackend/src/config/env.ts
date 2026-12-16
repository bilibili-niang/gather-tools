/**
 * 环境变量结构化校验（zod schema）
 * 替代 main.ts 中手写的 REQUIRED_ENV_KEYS 检查：
 * - 启动期 fail-fast：必填缺失 / 类型非法 → 抛 EnvValidationError（含逐项明细）
 * - 类型可推导：loadEnvConfig 返回值带 z.infer 推导类型
 * - 向后兼容：PORT / JWT_SECRET / REDIS_URL / METRICS_TOKEN 均可选，历史 .env 缺这些键不崩
 *
 * z 取自 koa-swagger-decorator（项目惯例，同 controller/Upload/index.ts:2）
 */
import { z } from 'koa-swagger-decorator'

/**
 * 必填非空 string：拒绝缺失与纯空白值（对齐原手写 String(value).trim() === '' 校验语义）
 */
const requiredString = (key: string) =>
  z
    .string({ required_error: `缺少必填环境变量 ${key}` })
    .refine(value => value.trim().length > 0, `${key} 不能为空字符串`)

/**
 * 环境变量 schema
 * 必填：数据库连接五项（沿用原手写校验 REQUIRED_ENV_KEYS 集合，DATABASE_NAME 保持必填防放宽）
 * 可选：PORT / JWT_SECRET / REDIS_URL / METRICS_TOKEN（向后兼容）
 */
export const envSchema = z.object({
  DATABASE_HOST: requiredString('DATABASE_HOST'),
  USER_NAME: requiredString('USER_NAME'),
  DATABASE_PASSWORD: requiredString('DATABASE_PASSWORD'),
  DATABASE_NAME: requiredString('DATABASE_NAME'),
  // coerce：.env 中端口以字符串形态出现，统一转 number 后校验范围
  DATABASE_PORT: z.coerce
    .number({ invalid_type_error: 'DATABASE_PORT 缺失或不是合法数字' })
    .int('DATABASE_PORT 必须是整数')
    .min(1, 'DATABASE_PORT 不能小于 1')
    .max(65535, 'DATABASE_PORT 不能大于 65535'),
  PORT: z.coerce
    .number({ invalid_type_error: 'PORT 不是合法数字' })
    .int('PORT 必须是整数')
    .min(1, 'PORT 不能小于 1')
    .max(65535, 'PORT 不能大于 65535')
    .optional(),
  // 向后兼容：现状 JWT 不强制校验，先 optional；后续接入强制 JWT 时建议收紧为必填
  JWT_SECRET: z.string().optional(),
  // 无 Redis 时全链路自动降级（内存兜底），REDIS_URL 仅生产可选
  REDIS_URL: z.string().optional(),
  // /api/metrics 鉴权 token：未配置时仅放行 loopback（见 controller/Health/metrics.ts）
  METRICS_TOKEN: z.string().optional()
})

/** loadEnvConfig 返回类型：schema 推导字段 + raw 兜底透传的任意键 */
export type EnvConfig = z.infer<typeof envSchema> & Record<string, string | number | undefined>

/**
 * 环境变量校验失败异常
 * issues 为逐条「键: 原因」明细，供启动日志打印
 * 错误家族归属（总案 P4）：启动期 fatal，仅在 main.ts 启动链路消费——
 * 不继承 BusinessError（无 HTTP 语义），保持精确 instanceof 捕获
 */
export class EnvValidationError extends Error {
  readonly issues: string[]

  constructor(issues: string[]) {
    super(`环境变量校验失败，共 ${issues.length} 项:\n  - ${issues.join('\n  - ')}`)
    this.name = 'EnvValidationError'
    this.issues = issues
  }
}

/**
 * 解析并校验环境变量
 * @param raw dotenv.config().parsed 的结果（键值均为 string；缺省视为空对象）
 * @returns schema 校验后的字段 + raw 原样透传（保留 schema 未声明键，避免破坏 env.PORT 等既有读法）
 * @throws EnvValidationError 必填缺失 / 类型非法时抛出，issues 含缺失与非法明细
 */
export function loadEnvConfig(raw: Record<string, string | undefined> = {}): EnvConfig {
  const parsed = envSchema.safeParse(raw ?? {})
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => {
      const key = issue.path.join('.') || '(root)'
      return `${key}: ${issue.message}`
    })
    throw new EnvValidationError(issues)
  }
  // raw 兜底透传：schema 未声明的键原样保留（历史 env.PORT 等读法不受影响）
  return { ...raw, ...parsed.data }
}
