// 金融与生活计算内核（W2 mortgage/life/eta/percentage 工具共用，纯函数）
import { bridgeT } from '@pkg/utils'
import dayjs from 'dayjs'

// —— 房贷 —— //

/** LPR 默认值（人工维护：国务院/央行公布后更新） */
export const LATEST_LPR = {
  /** 商贷 5 年期以上 LPR，2026-08-20 公布 */
  commercial: 3.5,
  publishedAt: '2026-08-20',
  /** 公积金首套 5 年以上 */
  fundFirst: 2.6,
  /** 公积金二套 5 年以上 */
  fundSecond: 3.075
} as const

export type RepaymentMode = 'equal-payment' | 'equal-principal'

export interface MortgageInput {
  /** 商贷金额（万元） */
  commercialAmount: number
  /** 公积金金额（万元） */
  fundAmount: number
  /** 贷款年限（年） */
  years: number
  /** 商贷年利率（%，默认 LPR） */
  commercialRate: number
  /** 公积金年利率（%） */
  fundRate: number
  mode: RepaymentMode
}

export interface MortgageSummary {
  /** 首月月供（等额本金首月最高） */
  firstMonthPayment: number
  /** 末月月供 */
  lastMonthPayment: number
  totalInterest: number
  totalPayment: number
  months: number
}

/** 等额本息：月供 = P·r·(1+r)^n / ((1+r)^n - 1) */
function equalPaymentMonthly(principal: number, monthlyRate: number, months: number): number {
  if (monthlyRate === 0) return principal / months
  const factor = (1 + monthlyRate) ** months
  return (principal * monthlyRate * factor) / (factor - 1)
}

/** 等额本金：第 k 期月供 = P/n + (P - (k-1)·P/n)·r */
function equalPrincipalAt(principal: number, monthlyRate: number, months: number, k: number): number {
  return principal / months + (principal - ((k - 1) * principal) / months) * monthlyRate
}

function summarizeSingle(principal: number, annualRate: number, months: number, mode: RepaymentMode): MortgageSummary {
  const r = annualRate / 100 / 12
  if (mode === 'equal-payment') {
    const monthly = equalPaymentMonthly(principal, r, months)
    return {
      firstMonthPayment: monthly,
      lastMonthPayment: monthly,
      totalInterest: monthly * months - principal,
      totalPayment: monthly * months,
      months
    }
  }
  const first = equalPrincipalAt(principal, r, months, 1)
  const last = equalPrincipalAt(principal, r, months, months)
  // 总利息 = 各期利息和 = r · P · (n + 1) / 2
  const totalInterest = r * principal * ((months + 1) / 2)
  return {
    firstMonthPayment: first,
    lastMonthPayment: last,
    totalInterest,
    totalPayment: principal + totalInterest,
    months
  }
}

/** 房贷汇总（商贷+公积金组合；金额单位：万元 → 元） */
export function calculateMortgage(input: MortgageInput): MortgageSummary {
  const months = input.years * 12
  const commercial = summarizeSingle(input.commercialAmount * 10000, input.commercialRate, months, input.mode)
  const fund = summarizeSingle(input.fundAmount * 10000, input.fundRate, months, input.mode)
  return {
    firstMonthPayment: commercial.firstMonthPayment + fund.firstMonthPayment,
    lastMonthPayment: commercial.lastMonthPayment + fund.lastMonthPayment,
    totalInterest: commercial.totalInterest + fund.totalInterest,
    totalPayment: commercial.totalPayment + fund.totalPayment,
    months
  }
}

// —— 人生计算器 —— //

export interface LifeStats {
  birthDate: string
  livedDays: number
  totalDays: number
  /** 0~100，一位小数 */
  progressPercent: number
  remainDays: number
  /** 下一个整千天节点 */
  nextRoundDay: { days: number; date: string; inDays: number } | null
  /** 退休日期（渐进式默认：男 63 / 女 58） */
  retireDate: string
  retireInDays: number
  livedWeeks: number
  nextBirthday: { date: string; inDays: number; turningAge: number }
}

export function calculateLife(birth: string, lifeExpectancy: number, gender: 'male' | 'female', now = dayjs()): LifeStats {
  const birthDate = dayjs(birth)
  if (!birthDate.isValid()) throw new Error(bridgeT('tools.ui.utils.finance.badBirth'))

  const livedDays = now.diff(birthDate, 'day')
  if (livedDays < 0) throw new Error(bridgeT('tools.ui.utils.finance.birthFuture'))
  const totalDays = Math.round(lifeExpectancy * 365.2425)
  const progressPercent = Number(((livedDays / totalDays) * 100).toFixed(1))
  const remainDays = Math.max(0, totalDays - livedDays)
  const livedWeeks = Math.floor(livedDays / 7)

  // 下一个整千天
  const nextThousand = (Math.floor(livedDays / 1000) + 1) * 1000

  // 退休（当天生日；仅按年份近似）
  const retireAge = gender === 'male' ? 63 : 58
  const retireDate = birthDate.add(retireAge, 'year')
  const retireInDays = retireDate.diff(now, 'day')

  // 下一个生日
  const turningAge = now.diff(birthDate, 'year') + 1
  let nextBirthday = birthDate.add(turningAge, 'year')
  if (nextBirthday.isBefore(now, 'day')) nextBirthday = birthDate.add(turningAge + 1, 'year')

  return {
    birthDate: birthDate.format('YYYY-MM-DD'),
    livedDays,
    totalDays,
    progressPercent,
    remainDays,
    livedWeeks,
    nextRoundDay: livedDays >= totalDays ? null : {
      days: nextThousand,
      date: birthDate.add(nextThousand, 'day').format('YYYY-MM-DD'),
      inDays: nextThousand - livedDays
    },
    retireDate: retireDate.format('YYYY-MM-DD'),
    retireInDays,
    nextBirthday: {
      date: nextBirthday.format('YYYY-MM-DD'),
      inDays: nextBirthday.diff(now, 'day'),
      turningAge
    }
  }
}

// —— ETA 计算 —— //

export interface EtaInput {
  doneCount: number
  spentMinutes: number
  totalCount: number
}

export interface EtaResult {
  /** 单任务平均耗时（分钟） */
  perTaskMinutes: number
  totalMinutes: number
  remainMinutes: number
  /** 预计完成时刻（从 from 起） */
  etaTime: string
  /** 人性化剩余时长（如「2 小时 15 分钟」） */
  remainHuman: string
}

/** 把分钟数格式化为人类可读时长 */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes < 0) return '—'
  const total = Math.round(minutes)
  const days = Math.floor(total / 1440)
  const hours = Math.floor((total % 1440) / 60)
  const mins = total % 60
  const parts: string[] = []
  if (days) parts.push(bridgeT('tools.ui.utils.finance.dDays', { n: days }))
  if (hours) parts.push(bridgeT('tools.ui.utils.finance.dHours', { n: hours }))
  if (mins || !parts.length) parts.push(bridgeT('tools.ui.utils.finance.dMins', { n: mins }))
  return parts.join(' ')
}

export function calculateEta(input: EtaInput, now = dayjs()): EtaResult {
  const { doneCount, spentMinutes, totalCount } = input
  if (doneCount <= 0) throw new Error(bridgeT('tools.ui.utils.finance.donePositive'))
  if (totalCount < doneCount) throw new Error(bridgeT('tools.ui.utils.finance.totalLtDone'))
  const perTaskMinutes = spentMinutes / doneCount
  const totalMinutes = perTaskMinutes * totalCount
  const remainMinutes = perTaskMinutes * (totalCount - doneCount)
  return {
    perTaskMinutes: Number(perTaskMinutes.toFixed(2)),
    totalMinutes: Number(totalMinutes.toFixed(1)),
    remainMinutes: Number(remainMinutes.toFixed(1)),
    etaTime: now.add(remainMinutes, 'minute').format('YYYY-MM-DD HH:mm'),
    remainHuman: formatDuration(remainMinutes)
  }
}

// —— 百分比 —— //

export function percentageOf(value: number, percent: number): number {
  return Number(((value * percent) / 100).toFixed(6))
}

export function whatPercent(part: number, whole: number): number {
  if (whole === 0) return NaN
  return Number(((part / whole) * 100).toFixed(4))
}

/** 增/降幅：new 相对 old 变化百分比 */
export function changePercent(oldValue: number, newValue: number): number {
  if (oldValue === 0) return NaN
  return Number((((newValue - oldValue) / Math.abs(oldValue)) * 100).toFixed(4))
}
