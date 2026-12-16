/**
 * 市场邮件统一渲染模块（2026-11-11 需求 §2.5）
 *
 * 三套渲染函数：研判日报 / 异动提醒 / 事件提醒。纯函数（无 IO），节点负责查数据。
 *
 * 自适应策略（邮件客户端兼容口径）：
 * - 移动优先单列布局：条目块天然纵向堆叠，PC 仅靠容器 max-width 限宽居中——
 *   即使客户端剥掉 <style>（桌面 Outlook），布局退化为全宽单列依然可读
 * - 关键样式全部内联（防剥 style），媒体查询只做窄屏 padding 增强放 <style>
 * - 正文 14px / 行高 1.6，免责声明 12px；功能色仅红涨/绿跌/中性灰三色
 *
 * 去 AI 味（需求 §2.5）：短段落 + 留白分组 + 一句话点题；无客套称呼、
 * 无「综上所述」式套话；不做工整大表格与卡片矩阵；免责固定一行小字收尾。
 */

const C = {
  text: '#333333',
  subtle: '#777777',
  faint: '#999999',
  line: '#e5e5e5',
  up: '#c0392b',
  down: '#1e8e5a',
  flat: '#8a8a8a'
}

const wrap = (title: string, body: string): string =>
  `<div style="max-width:640px;width:100%;margin:0 auto;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;font-size:14px;line-height:1.6;color:${C.text}">` +
  `<style>@media (max-width:480px){.mk-wrap{padding:16px 14px !important}}</style>` +
  `<div class="mk-wrap" style="padding:24px 20px">` +
  body +
  `<p style="margin:28px 0 0;padding-top:12px;border-top:1px solid ${C.line};font-size:12px;color:${C.faint}">` +
  title +
  ` · 由程序自动发送 · 本内容仅供参考，不构成投资建议</p></div></div>`

/** 涨跌色与符号（A 股红涨绿跌；null 显示 --） */
const pctSpan = (v: number | null | undefined): string => {
  if (v === null || v === undefined || !Number.isFinite(v)) return `<span style="color:${C.flat}">--</span>`
  const color = v > 0 ? C.up : v < 0 ? C.down : C.flat
  const s = `${v > 0 ? '+' : ''}${v.toFixed(2)}%`
  return `<span style="color:${color};font-weight:600">${s}</span>`
}

const section = (label: string, inner: string): string =>
  `<p style="margin:20px 0 8px;font-size:13px;color:${C.subtle};letter-spacing:1px">${label}</p>${inner}`

const ACTION_LABEL: Record<string, string> = { buy: '买入', reduce: '减持', hold: '观望' }
const CONVICTION_LABEL: Record<string, string> = { high: '把握较大', medium: '一般', low: '把握较小' }
const DIRECTION_LABEL: Record<string, string> = { tech: '科技', bond_dividend_lowvol: '国债&红利低波', pan_market: '全市场ETF' }
const directionLabel = (key: string) => DIRECTION_LABEL[key] ?? key

// ---------- 研判日报 ----------

export interface WatchMailInput {
  /** 方向中文（科技 / 国债&红利低波） */
  directionLabel: string
  /** 日期 YYYY-MM-DD */
  tradeDate: string
  slot: 'am' | 'pm'
  watch: {
    action: string
    conviction: string
    amountSuggestion: number | null
    reasons: string | null
    riskNotes: string | null
    watchedFocus: Array<{ symbol: string; name?: string; conclusion?: string }> | null
  }
  /** C2 昨日复盘（昨日无已回填行传空数组，板块省略） */
  recap: Array<{ direction: string; slot: string; action: string; conviction: string; actualChangePct: number | null; hit: boolean | null }>
}

const slotLabel = (slot: string) => (slot === 'am' ? '早盘' : '晚间')

export const renderWatchMail = (input: WatchMailInput): { html: string; subject: string } => {
  const { watch } = input
  const action = ACTION_LABEL[watch.action] ?? watch.action
  const actionColor = watch.action === 'buy' ? C.up : watch.action === 'reduce' ? C.down : C.flat
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">【${input.directionLabel} · ${slotLabel(input.slot)}研判】</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate}</p>`

  const parts: string[] = [head]

  const amount = watch.amountSuggestion ? `，参考金额 ${watch.amountSuggestion} 元` : ''
  parts.push(
    section('今天怎么看', `<p style="margin:0">倾向 <span style="color:${actionColor};font-weight:600">${action}</span>（${CONVICTION_LABEL[watch.conviction] ?? watch.conviction}${amount}）。</p>`)
  )

  if (watch.reasons) {
    const paras = watch.reasons
      .split(/[\n。；;]+/)
      .map(s => s.trim())
      .filter(s => s.length > 4)
      .slice(0, 4)
    const inner = paras.map(p => `<p style="margin:0 0 8px">${p}。</p>`).join('')
    parts.push(section('理由', inner))
  }

  if (Array.isArray(watch.watchedFocus) && watch.watchedFocus.length) {
    const rows = watch.watchedFocus
      .map(f => {
        const name = f.name ? `${f.name} ` : ''
        return `<p style="margin:0 0 6px"><span style="color:${C.subtle}">${f.symbol}</span> ${name}— ${f.conclusion ?? '--'}</p>`
      })
      .join('')
    parts.push(section('关注标的逐个说', rows))
  }

  if (watch.riskNotes) {
    parts.push(section('风险提示', `<p style="margin:0;color:${C.subtle}">${watch.riskNotes}</p>`))
  }

  if (input.recap.length) {
    const HIT_LABEL = (hit: boolean | null) => (hit === null ? 'hold 不判' : hit ? '中' : '失')
    const hitColor = (hit: boolean | null) => (hit === null ? C.faint : hit ? C.up : C.down)
    const rows = input.recap
      .map(r => {
        const act = ACTION_LABEL[r.action] ?? r.action
        return `<p style="margin:0 0 6px">${directionLabel(r.direction)} ${slotLabel(r.slot)}说${act}（${CONVICTION_LABEL[r.conviction] ?? r.conviction}）— 实际 ${pctSpan(r.actualChangePct)}，<span style="color:${hitColor(r.hit)}">${HIT_LABEL(r.hit)}</span></p>`
      })
      .join('')
    parts.push(section('昨天说对了没', rows))
  }

  return {
    html: wrap('市场情报研判', parts.join('')),
    subject: `${input.directionLabel}${slotLabel(input.slot)}研判（${input.tradeDate}）`
  }
}

// ---------- 异动提醒 ----------

export interface AnomalyMailInput {
  tradeDate: string
  time: string
  items: Array<{
    symbol: string
    name: string
    changePct: number | null
    rules: string[]
    /** C1 事件背景（当日 LLM 判定关联，无则 undefined） */
    eventContext?: { direction: string; impact: string; analysis: string }
  }>
}

const IMPACT_LABEL: Record<string, string> = { high: '高影响', medium: '中影响', low: '低影响' }
const DIR_COLOR: Record<string, string> = { 利好: C.up, 利空: C.down, 中性: C.flat }

export const renderAnomalyMail = (input: AnomalyMailInput): { html: string; subject: string } => {
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">盘中异动：${input.items.length} 个标的触发规则</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate} ${input.time} · 同一标的今天只提醒一次</p>`

  const blocks = input.items
    .map(it => {
      const eventLine = it.eventContext
        ? `<p style="margin:8px 0 0;font-size:13px;color:${C.subtle}">事件背景：<span style="color:${DIR_COLOR[it.eventContext.direction] ?? C.flat}">${it.eventContext.direction} · ${IMPACT_LABEL[it.eventContext.impact] ?? it.eventContext.impact}</span> — ${it.eventContext.analysis.slice(0, 80)}</p>`
        : ''
      return (
        `<div style="margin:16px 0 0;padding:12px 0;border-top:1px solid ${C.line}">` +
        `<p style="margin:0">${it.symbol} ${it.name} ${pctSpan(it.changePct)}</p>` +
        `<p style="margin:4px 0 0;font-size:13px;color:${C.subtle}">${it.rules.join('；')}</p>` +
        eventLine +
        `</div>`
      )
    })
    .join('')

  return {
    html: wrap('市场异动监控', head + blocks),
    subject: `市场异动提醒（${input.tradeDate} ${input.time}，${input.items.length} 项）`
  }
}

// ---------- 事件提醒 ----------

export interface EventMailInput {
  tradeDate: string
  time: string
  items: Array<{
    direction: string
    targets: string[]
    analysis: string | null
    events: string[]
  }>
  /** 标题（正文大标题与 subject 共用；默认「盘中事件提醒」，15 分钟批链传「盘中聚合研判」保持原标题识别） */
  title?: string
  /** 头部第二行口径小字（默认实时快讯口径；batch 链传「本批新闻 N 条 · 每 15 分钟聚合判定」） */
  note?: string
}

export const renderEventMail = (input: EventMailInput): { html: string; subject: string } => {
  const title = input.title ?? '盘中事件提醒'
  const note = input.note ?? 'LLM 依据实时快讯判定，中低影响只进时间轴不打扰'
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">${title}：${input.items.length} 条高影响判定</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate} ${input.time} · ${note}</p>`

  const blocks = input.items
    .map(it => {
      const dir = DIR_COLOR[it.direction] ?? C.flat
      return (
        `<div style="margin:16px 0 0;padding:12px 0;border-top:1px solid ${C.line}">` +
        `<p style="margin:0"><span style="color:${dir};font-weight:600">${it.direction}</span>` +
        (it.targets.length ? `<span style="color:${C.subtle}"> 影响 ${it.targets.join('、')}</span>` : '') +
        `</p>` +
        `<p style="margin:6px 0 0">${it.analysis ?? '--'}</p>` +
        (it.events.length
          ? `<p style="margin:6px 0 0;font-size:12px;color:${C.faint}">事件：${it.events.slice(0, 3).join(' / ')}</p>`
          : '') +
        `</div>`
      )
    })
    .join('')

  return {
    html: wrap(title, head + blocks),
    subject: `${title}（${input.tradeDate} ${input.time}，高影响 ${input.items.length} 项）`
  }
}

// ============ 黄金行情邮件（.docs/11-12/黄金行情监听需求.md M3） ============

export interface GoldAlertMailItem {
  sourceId: string
  productName: string | null
  prevPrice: number | null
  currPrice: number | null
  changeAmt: number | null
  changePct: number | null
  direction: string
}

export interface GoldAlertMailInput {
  tradeDate: string
  time: string
  items: GoldAlertMailItem[]
}

export interface OutlookAlertMailInput {
  tradeDate: string
  slot: string
  direction: string
  action: string
  conviction: string
  amount: number | string | null
  reasons: string | string[] | null
  watchedFocus: string[]
}

/** 研判×自选联动提醒（T1-5b）：高把握非观望研判即发（无异动静默不发——normal 级受静默闸） */
export const renderOutlookAlertMail = (input: OutlookAlertMailInput): { html: string; subject: string } => {
  const title = '研判联动提醒'
  const actionLabel = ACTION_LABEL[input.action] ?? input.action
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">${directionLabel(input.direction)} · ${slotLabel(input.slot)}研判：<span style="color:${input.action === 'buy' ? C.up : C.down};font-weight:600">${actionLabel}</span>（把握 ${CONVICTION_LABEL[input.conviction] ?? input.conviction}）</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate} · 命中自选持仓，建议核对仓位</p>`

  const amountLine =
    input.amount === null || input.amount === undefined
      ? ''
      : `<p style="margin:8px 0 0;font-size:13px;color:${C.subtle}">单笔金额建议：${String(input.amount)} 元</p>`
  const reasonText = Array.isArray(input.reasons) ? input.reasons.join('；') : input.reasons ?? ''
  const reasonLine = reasonText ? `<p style="margin:8px 0 0;font-size:13px;color:${C.subtle}">理由：${reasonText.slice(0, 160)}</p>` : ''
  const focusLine = input.watchedFocus.length
    ? `<p style="margin:8px 0 0;font-size:13px;color:${C.subtle}">关注标的：${input.watchedFocus.join('、')}</p>`
    : ''

  return {
    html: wrap(title, head + amountLine + reasonLine + focusLine),
    subject: `${title}：${directionLabel(input.direction)} ${actionLabel}（把握大，${input.slot === 'am' ? '早盘' : '晚间'}）`
  }
}

/** 阈值异动即时邮件：黄金品种超阈值即发（无异动静默） */
export const renderGoldAlertMail = (input: GoldAlertMailInput): { html: string; subject: string } => {
  const title = '黄金价格异动提醒'
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">黄金异动：${input.items.length} 个品种超阈值</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate} ${input.time} · 阈值 cron_config gold_alert_threshold 可调</p>`

  const blocks = input.items
    .map(it => {
      const name = it.productName ?? it.sourceId
      const move =
        `${it.prevPrice === null ? '--' : Number(it.prevPrice).toFixed(2)} → ${it.currPrice === null ? '--' : Number(it.currPrice).toFixed(2)} 元/克 ` +
        `<span style="color:${it.direction === 'up' ? C.up : C.down};font-weight:600">${it.changeAmt !== null && it.changeAmt > 0 ? '+' : ''}${it.changeAmt === null ? '--' : it.changeAmt.toFixed(2)}（${it.changePct === null ? '--' : it.changePct.toFixed(2)}%）</span>`
      return (
        `<div style="margin:16px 0 0;padding:12px 0;border-top:1px solid ${C.line}">` +
        `<p style="margin:0">${it.sourceId} ${name}</p>` +
        `<p style="margin:4px 0 0;font-size:13px;color:${C.subtle}">${move}</p>` +
        `</div>`
      )
    })
    .join('')

  return {
    html: wrap(title, head + blocks),
    subject: `${title}：${input.items.length} 个品种超阈值（${input.tradeDate} ${input.time}）`
  }
}

export interface GoldDailyMailInput {
  tradeDate: string
  time: string
  /** 当日快照（上金所品种 + M2 银行口径） */
  quotes: Array<{
    sourceId: string
    productName: string | null
    latestPrice: number | null
    prevClose: number | null
    changeAmt: number | null
    changePct: number | null
    sourceType: string
  }>
  /** 当日阈值告警（可能为空） */
  alerts: GoldAlertMailItem[]
  /** 当日黄金新闻标题样本（M4，可能为空） */
  news?: Array<{ title: string; source: string }>
  /** LLM 黄金消息研判样本（GOLD_EVENT_SYSTEM 产出，可能为空） */
  analyses?: Array<{ direction: string; impact: string; analysis: string }>
}

/** 每日黄金日报：当日全线快照 + 告警回顾 + 黄金消息与 LLM 研判（M4 并入） */
export const renderGoldDailyMail = (input: GoldDailyMailInput): { html: string; subject: string } => {
  const title = '黄金日报'
  const head =
    `<p style="margin:0 0 4px;font-size:17px;font-weight:600">黄金日报：${input.quotes.length} 个品种</p>` +
    `<p style="margin:0;font-size:13px;color:${C.faint}">${input.tradeDate} ${input.time} · 上海黄金交易所现货（东财 push2）</p>`

  const rows = input.quotes
    .map(q => {
      const chg =
        q.changePct === null
          ? `<span style="color:${C.flat}">--</span>`
          : `<span style="color:${q.changePct > 0 ? C.up : q.changePct < 0 ? C.down : C.flat};font-weight:600">${q.changePct > 0 ? '+' : ''}${q.changePct.toFixed(2)}%</span>`
      const price = q.latestPrice === null ? '--' : Number(q.latestPrice).toFixed(2)
      return (
        `<tr>` +
        `<td style="padding:6px 10px 6px 0">${q.sourceId} ${q.productName ?? ''}</td>` +
        `<td style="padding:6px 10px 6px 0;text-align:right">${price}</td>` +
        `<td style="padding:6px 0 6px 10px;text-align:right">${chg}</td>` +
        `</tr>`
      )
    })
    .join('')

  const quotesBlock = section(
    '当日快照',
    `<table style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table>`
  )

  const alertsBlock = input.alerts.length
    ? section(
        '阈值异动',
        input.alerts
          .map(a => {
            const name = a.productName ?? a.sourceId
            const color = a.direction === 'up' ? C.up : C.down
            return `<p style="margin:4px 0 0;font-size:13px"><span style="color:${color};font-weight:600">${a.direction === 'up' ? '▲' : '▼'}</span> ${a.sourceId} ${name} ${a.prevPrice === null ? '--' : Number(a.prevPrice).toFixed(2)} → ${a.currPrice === null ? '--' : Number(a.currPrice).toFixed(2)} 元/克（${a.changePct === null ? '--' : a.changePct.toFixed(2)}%）</p>`
          })
          .join('')
      )
    : section('阈值异动', `<p style="margin:4px 0 0;font-size:13px;color:${C.subtle}">今日无异动触发</p>`)

  const newsLine = input.news?.length
    ? section(
        '黄金消息（样本）',
        input.news.map(n => `<p style="margin:4px 0 0;font-size:13px;color:${C.subtle}">· ${n.title}<span style="color:${C.faint}">（${n.source}）</span></p>`).join('')
      )
    : ''
  const analysisLine = input.analyses?.length
    ? section(
        '消息研判',
        input.analyses
          .map(a => {
            const impactLabel = a.impact === 'high' ? '高影响' : a.impact === 'medium' ? '中影响' : '低影响'
            const color = a.direction === '利好' ? C.up : a.direction === '利空' ? C.down : C.flat
            return `<p style="margin:4px 0 0;font-size:13px"><span style="color:${color};font-weight:600">${a.direction}</span> · ${impactLabel} — ${a.analysis.slice(0, 90)}</p>`
          })
          .join('')
      )
    : ''

  return {
    html: wrap(title, head + quotesBlock + alertsBlock + newsLine + analysisLine),
    subject: `${title}：${input.quotes.length} 品种（${input.tradeDate}${input.alerts.length ? `，异动 ${input.alerts.length} 项` : ''}）`
  }
}
