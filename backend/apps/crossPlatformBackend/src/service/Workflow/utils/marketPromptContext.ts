/**
 * 市场研判 prompt 上下文工厂（.docs/11-12/市场情报研判深化需求.md T0-1/T0-2；
 * 连续性注入 .docs/11-16/事件判定连续性注入实施记录.md）
 *
 * 四件事：
 * 1. system 模板常量化（股票/黄金两版，prompt 升级必须 bump PROMPT_VERSION——T2-13 判定版本号根）
 * 2. getWatchedQuoteContext()：watched 标的近 5 交易日行情文本（治「LLM 盲判」——
 *    2026-11-12 实读 marketEventAnalysis 原 prompt 只有 watched 清单与新闻标题，无任何价位信息）
 * 3. getRecentImpactsContext()：近期事件判定 + 已到期后验两段历史（治「每次单一事件无连续性」，
 *    2026-11-16 用户拍板推翻 11-10/11-11「不喂回 LLM」口径——喂的是历史判定与客观结果，非归因因果）
 * 4. 模板输出契约：impacts JSON（两版一致，节点侧解析无差别）
 */
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import MarketEventImpact from '@/schema/market/MarketEventImpact'
import MarketService from '@/service/Market/MarketService'
import { Op, Sequelize } from 'sequelize'

/** 判定 prompt 版本（写入 market_event_impact.promptVersion，命中率分桶/对比按版本过滤） */
export const PROMPT_VERSION = 'v2'

/**
 * 判定连续性引导句（2026-11-16 方案A）：stock 与聚合两版 system 共用，
 * 改口径只改这里——两处内联拷贝曾是漏改风险（审查建议③）
 */
export const JUDGMENT_CONTINUITY_RULE =
  '判定连续性：同类事件的判定方向应与近期判定历史保持一致，除非出现新的强证据；后验结果用于校准影响级别的把握度。\n'

/** 股票/基金体系事件分析 system（原 marketEventAnalysis 内联文本外置，语义等价） */
export const STOCK_EVENT_SYSTEM =
  '你是 A 股市场的事件影响分析员。输入是盘中最新发生的新闻快讯清单、当前关注标的清单，以及近期事件判定历史与后验结果（如有）。\n' +
  '任务：判断每条事件与哪些板块/关注标的相关、利好利空、影响级别。\n' +
  '影响级别口径：high=可能显著改变当日/次日走势的重量级事件（重大政策、宏观数据超预期大幅偏离、权重公司重大公告、地缘突发）；' +
  'medium=板块级扰动；low=常规资讯。\n' +
  JUDGMENT_CONTINUITY_RULE +
  '只输出一个 JSON 对象：{"impacts":[{"targets":["板块名或标的代码"],"impact":"high|medium|low","direction":"利好|利空|中性","analysis":"一句话分析","events":["涉及的事件标题"]}]}。\n' +
  '无关紧要的事件归入 low 并合并。不要输出 JSON 以外的任何文字。'

/** 黄金体系事件分析 system（品种族专属判定要素；M4 黄金新闻分析节点挂此版） */
export const GOLD_EVENT_SYSTEM =
  '你是贵金属（黄金）市场的事件影响分析员。输入是最新发生的新闻快讯清单与美元背景。\n' +
  '任务：判断每条事件对金价的方向（利好=推涨、利空=压制）、影响级别，analysis 需点明作用路径。\n' +
  '判定要素（按优先级）：实际利率预期（通胀/美联储表态/非农CPI）、美元指数方向（负相关）、避险情绪（地缘/金融风险，正向）、' +
  '央行购金与黄金 ETF 持仓线索、实物供需（金店/积存金需求）。\n' +
  '影响级别口径：high=FOMC/非农/CPI 超预期、地缘冲突升级、央行重大购金公告；medium=阶段性数据与ETF持仓变化；low=常规资讯。\n' +
  '只输出一个 JSON 对象：{"impacts":[{"targets":["品种代码如 AU9999"],"impact":"high|medium|low","direction":"利好|利空|中性","analysis":"一句话分析（点明作用路径）","events":["涉及的事件标题"]}]}。\n' +
  '不要输出 JSON 以外的任何文字。'

/** watched 标的近 N 交易日行情文本（LLM user 段注入；无数据返回空串） */
export async function getWatchedQuoteContext(days = 5): Promise<string> {
  const sub = await new MarketService().getSubscription()
  // watched 清单（direction key + code + name），与 marketEventAnalysis 原提取逻辑同构
  const watched = sub.directions.flatMap(d =>
    (d.symbols ?? [])
      .filter(s => s?.watched)
      .map(s => ({ direction: d.key, code: s.code, name: s.name ?? s.code }))
  )
  if (!watched.length) return ''

  const codes = [...new Set(watched.map(w => w.code))]
  // 近 N 交易日窗口（tradeDate 北京墙钟口径，直接字符串比较）
  const from = new Date(Date.now() + 8 * 3600 * 1000)
  from.setUTCDate(from.getUTCDate() - Math.ceil(days * 1.6)) // 日历日≈交易日×1.4 余量，双休不回填
  const fromDate = from.toISOString().slice(0, 10)

  const rows = await MarketQuoteDaily.findAll({
    where: { symbol: codes as any, tradeDate: { gte: fromDate } as any },
    order: [['tradeDate', 'DESC']],
    attributes: ['direction', 'symbol', 'tradeDate', 'close', 'changePct'],
    raw: true
  }) as any[]

  if (!rows.length) return ''

  // 按 direction+symbol 分组，每组截前 days 行
  const byKey = new Map<string, any[]>()
  for (const r of rows) {
    const key = `${r.direction}|${r.symbol}`
    const list = byKey.get(key) ?? []
    if (list.length < days) list.push(r)
    byKey.set(key, list)
  }

  const lines = watched
    .map(w => {
      const list = byKey.get(`${w.direction}|${w.code}`) ?? []
      if (!list.length) return null
      const seq = list
        .slice()
        .reverse() // 旧→新
        .map(r => `${r.tradeDate.slice(5)} ${r.close === null ? '--' : Number(r.close)}(${r.changePct === null ? '--' : Number(r.changePct).toFixed(2) + '%'})`)
        .join(' ')
      const latest = list[0]
      return `${w.code} ${w.name} 最新收盘 ${latest.close === null ? '--' : Number(latest.close)}（${latest.changePct === null ? '--' : Number(latest.changePct).toFixed(2) + '%'}）近${list.length}日: ${seq}`
    })
    .filter(Boolean)

  return lines.length ? `关注标的近期行情（供结合价位判断，非建议）：\n${lines.join('\n')}\n` : ''
}

/** hitLevel 中文口径（与 MarketService.backfillEventFollowups T2-10 分档一致） */
const HIT_LEVEL_TEXT: Record<string, string> = {
  strong: 'strong(≥1%)',
  normal: 'normal(≥0.3%)',
  weak: 'weak(同向<0.3%)',
  miss: 'miss(反向)',
  flat: 'flat(无波动)'
}

/**
 * 近期事件判定历史 + 已到期后验（连续性上下文，2026-11-16 方案A）
 *
 * 治「每次预测只基于单一事件」：两段历史进 user prompt——
 * A. 最近判定（high/medium 近 N 条）：同类事件判定方向延续，无新强证据勿翻转
 * B. 已到期后验（hitLevel 非空近 N 条，排除 A 已列）：T+1 实际走势校准影响级别把握
 *
 * 口径边界（与 11-10/11-11「不喂回」的差异）：喂的是「历史判定 + 客观后验结果」，
 * 不喂复盘归因（backfillEventFollowups 的归因文案仍只进展示层）——翻案记录见
 * .docs/11-16/事件判定连续性注入实施记录.md。
 * analyzedAt 用 DATE_FORMAT 字面量出字符串（规避 mysql2 DATE 对象 8 小时假象，仓内既有坑）。
 * 两段皆无数据返回空串（节点侧按空串跳过拼接）。
 */
export async function getRecentImpactsContext(opts?: { recentLimit?: number; maturedLimit?: number }): Promise<string> {
  const recentLimit = Math.max(1, Math.min(opts?.recentLimit ?? 10, 30))
  const maturedLimit = Math.max(1, Math.min(opts?.maturedLimit ?? 8, 30))
  const atExpr = [Sequelize.literal("DATE_FORMAT(analyzedAt, '%m-%d %H:%i')"), 'at']

  const recent = (await MarketEventImpact.findAll({
    where: { impact: { [Op.in]: ['high', 'medium'] } } as any,
    attributes: ['id', 'impact', 'direction', 'targets', 'analysis', 'events', atExpr as any],
    order: [['analyzedAt', 'DESC']],
    limit: recentLimit,
    raw: true
  })) as any[]
  const recentIds = recent.map(r => Number(r.id))

  const matured = (await MarketEventImpact.findAll({
    where: {
      hitLevel: { [Op.not]: null },
      ...(recentIds.length ? { id: { [Op.notIn]: recentIds } } : {})
    } as any,
    attributes: ['impact', 'direction', 'targets', 'analysis', 'events', 'hitLevel', 'followT1', atExpr as any],
    order: [['analyzedAt', 'DESC']],
    limit: maturedLimit,
    raw: true
  })) as any[]

  const targetText = (targets: unknown): string =>
    Array.isArray(targets) ? targets.map(String).slice(0, 3).join('、') : ''

  const parts: string[] = []
  if (recent.length) {
    const lines = recent.map(r => {
      const detail = String(r.analysis ?? (Array.isArray(r.events) && r.events[0] ? r.events[0] : '')).slice(0, 60)
      const targets = targetText(r.targets)
      return `- ${r.at} ${r.direction}/${r.impact}${targets ? ` ${targets}` : ''}${detail ? `：${detail}` : ''}`
    })
    parts.push(`近期事件判定历史（保持方向连续性：同类事件无新的强证据时勿翻转判定方向）：\n${lines.join('\n')}`)
  }
  if (matured.length) {
    const lines = matured.map(r => {
      // hitLevel 非空 ⇒ 回填时 pctList 非空（写入侧不变式），均值必可算
      const pcts = (Array.isArray(r.followT1) ? r.followT1 : [])
        .map((x: any) => Number(x?.changePct))
        .filter((n: number) => Number.isFinite(n))
      const avg = pcts.reduce((a: number, b: number) => a + b, 0) / pcts.length
      const detail = String(r.analysis ?? (Array.isArray(r.events) && r.events[0] ? r.events[0] : '')).slice(0, 60)
      const targets = targetText(r.targets)
      return `- ${r.at} ${r.direction}/${r.impact}${targets ? ` ${targets}` : ''}${detail ? `：${detail}` : ''} → T+1均值${avg >= 0 ? '+' : ''}${avg.toFixed(2)}%·${HIT_LEVEL_TEXT[String(r.hitLevel)] ?? r.hitLevel}`
    })
    parts.push(`历史判定后验（T+1 实际走势，供校准影响级别与把握度）：\n${lines.join('\n')}`)
  }
  return parts.length ? parts.join('\n') + '\n' : ''
}
