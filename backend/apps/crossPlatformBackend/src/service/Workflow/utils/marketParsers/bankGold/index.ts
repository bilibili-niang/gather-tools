/**
 * 黄金行情源注册表（黄金行情监听，.docs/11-12/黄金行情监听需求.md；期货源 M7，.docs/11-18/黄金期货行情源接入需求.md）
 *
 * newsPull「全源并采 + 单源失败不中断」同模式：一源一 prober，service 逐源调用，
 * 失败记入 sourceStatus（key → 错误消息），不影响其他源入库。
 * M1 sgx（上金所 push2）；M7 sinaFutures（新浪期货主连 AU0/AG0，小时级历史 5 个月深度）；
 * M2 逐家补银行积存金 prober（Playwright 抓包逆向官网接口），
 * 建行/交行 TLS legacy 特例在 prober 内自配 node:https agent（不全局改 Node 参数）。
 */
import { fetchSgxGoldQuotes, type NormalizedGoldQuote } from './sgx'
import { fetchSinaFuturesQuotes } from './sinaFutures'

export interface GoldProberDef {
  /** 源标识（sourceType 口径） */
  sourceType: 'sgx' | 'bank' | 'sinaFutures'
  /** 源 key（sourceStatus 上报用） */
  key: string
  /** 展示名 */
  label: string
  fetch: () => Promise<{ quotes: NormalizedGoldQuote[] }>
}

export const GOLD_PROBERS: GoldProberDef[] = [
  { sourceType: 'sgx', key: 'sgx-eastmoney', label: '上金所现货（东财 push2）', fetch: fetchSgxGoldQuotes },
  { sourceType: 'sinaFutures', key: 'sina-futures', label: '期货主连（新浪期货）', fetch: fetchSinaFuturesQuotes }
  // M2 候补：{ sourceType: 'bank', key: 'bank-icbc', label: '工行积存金', fetch: fetchIcbcGold }
]
