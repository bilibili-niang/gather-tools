/**
 * 夸克 Cookie 保活节点（业务方法节点，2026-10-22）：
 * 1:1 复刻 QuarkKeepAliveJob 的核心方法调用 keepAliveCookie()——
 * 节点即方法：无入参（cookie 配置单一数据源在 cron_config），输出 { ok, memberType } 给下游。
 * 失败不 throw（对齐 job 语义：保活失败是「返回失败态」而非「执行异常」），
 * 下游用 condition 节点按 {{引用.ok}} 决定是否告警。
 */
import type { NodeExecutor } from '../types'
import { keepAliveCookie } from '@/service/Share/QuarkPlayService'

export const quarkKeepAliveNode: NodeExecutor = {
  type: 'quarkKeepAlive',
  name: '夸克 Cookie 保活',
  icon: 'SafetyCertificateOutlined',
  group: 'business',
  outputHint: '{ ok, memberType }（ok=false 表示 cookie 可能已失效）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const r = await keepAliveCookie()
    return { ok: r.ok, memberType: r.memberType ?? null }
  }
}
