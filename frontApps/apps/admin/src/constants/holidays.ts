// ============================================================
// 中国法定节假日共享数据（调休级，唯一数据源）
//
// 消费方：views/holiday（节假日计算页）、views/tools/time-calculator
// （时间计算器的日期区间统计）。
//
// 维护约定：每年国务院办公厅公布放假安排后（通常 11~12 月）按年份块
// 追加，不修改历史年份；未收录年份由消费方给出诚实降级提示
// （参见需求文档 FR-D6），禁止用规则外推假装全知。
//
// 字段口径：
//   days     法定放假天数（仅展示口径，统计勿用）
//   restDays 实际休息日期（含被调休挪动的周末）→ 统计「真实休息日」
//   workDays 调休补班日期（周末但需上班）→ 统计「真实工作日」
// ============================================================

export interface Holiday {
  name: string
  /** 节日名 i18n key（AK 批并列，缺失时回退 name；数据值 date/days/workDays/restDays 不翻） */
  nameKey?: string
  /** 假日首日（YYYY-MM-DD） */
  date: string
  /** 法定放假天数（国务院安排公布前可缺省——缺省时消费方显示「安排待公布」） */
  days?: number
  /** 调休补班日期 */
  workDays?: string[]
  /** 实际休息日期（含被调休挪动的周末） */
  restDays?: string[]
  /** 视觉色调：用于卡片左侧条 + 月日徽章背景，留空则用主色（holiday 页消费） */
  accent?: string
}

export const HOLIDAYS: Holiday[] = [
  // 2025年
  { name: '元旦', nameKey: 'holiday.name.newYear', date: '2025-01-01', days: 1 },
  {
    name: '春节',
    nameKey: 'holiday.name.spring',
    date: '2025-01-29',
    days: 8,
    workDays: ['2025-01-26', '2025-02-08'],
    restDays: [
      '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31',
      '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04'
    ]
  },
  {
    name: '清明节',
    nameKey: 'holiday.name.qingming',
    date: '2025-04-04',
    days: 3,
    workDays: ['2025-04-06'],
    restDays: ['2025-04-04', '2025-04-05', '2025-04-06']
  },
  {
    name: '劳动节',
    nameKey: 'holiday.name.labor',
    date: '2025-05-01',
    days: 5,
    workDays: ['2025-04-27'],
    restDays: ['2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05']
  },
  {
    name: '端午节',
    nameKey: 'holiday.name.dragonBoat',
    date: '2025-05-31',
    days: 3,
    workDays: ['2025-05-26'],
    restDays: ['2025-05-31', '2025-06-01', '2025-06-02']
  },
  {
    name: '中秋节',
    nameKey: 'holiday.name.midAutumn',
    date: '2025-10-06',
    days: 3,
    workDays: ['2025-10-12'],
    restDays: ['2025-10-06', '2025-10-07', '2025-10-08']
  },
  {
    name: '国庆节',
    nameKey: 'holiday.name.nationalDay',
    date: '2025-10-01',
    days: 8,
    workDays: ['2025-09-28', '2025-10-11'],
    restDays: [
      '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04',
      '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08'
    ]
  },
  // 2026年（国务院办公厅 2025-11-04 公布《关于2026年部分节假日安排的通知》）
  {
    name: '元旦',
    nameKey: 'holiday.name.newYear',
    date: '2026-01-01',
    days: 3,
    workDays: ['2026-01-04'],
    restDays: ['2026-01-01', '2026-01-02', '2026-01-03']
  },
  {
    name: '春节',
    nameKey: 'holiday.name.spring',
    date: '2026-02-17',
    days: 9,
    workDays: ['2026-02-14', '2026-02-28'],
    restDays: [
      '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18',
      '2026-02-19', '2026-02-20', '2026-02-21', '2026-02-22',
      '2026-02-23'
    ]
  },
  {
    name: '清明节',
    nameKey: 'holiday.name.qingming',
    date: '2026-04-05',
    days: 3,
    restDays: ['2026-04-04', '2026-04-05', '2026-04-06']
  },
  {
    name: '劳动节',
    nameKey: 'holiday.name.labor',
    date: '2026-05-01',
    days: 5,
    workDays: ['2026-05-09'],
    restDays: ['2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05']
  },
  {
    name: '端午节',
    nameKey: 'holiday.name.dragonBoat',
    date: '2026-06-19',
    days: 3,
    restDays: ['2026-06-19', '2026-06-20', '2026-06-21']
  },
  {
    name: '中秋节',
    nameKey: 'holiday.name.midAutumn',
    date: '2026-09-25',
    days: 3,
    restDays: ['2026-09-25', '2026-09-26', '2026-09-27']
  },
  {
    name: '国庆节',
    nameKey: 'holiday.name.nationalDay',
    date: '2026-10-01',
    days: 7,
    workDays: ['2026-09-20', '2026-10-10'],
    restDays: [
      '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
      '2026-10-05', '2026-10-06', '2026-10-07'
    ]
  },
  // ============================================================
  // 2027年：节日日期为农历/节气既定事实；放假与调休安排尚未公布——
  // 依维护约定不做规则外推，待国务院办公厅公布（通常 2026 年 11~12 月）
  // 后补齐 days/restDays/workDays
  // ============================================================
  { name: '元旦', nameKey: 'holiday.name.newYear', date: '2027-01-01' },
  { name: '春节', nameKey: 'holiday.name.spring', date: '2027-02-06' },
  { name: '清明节', nameKey: 'holiday.name.qingming', date: '2027-04-05' },
  { name: '劳动节', nameKey: 'holiday.name.labor', date: '2027-05-01' },
  { name: '端午节', nameKey: 'holiday.name.dragonBoat', date: '2027-06-09' },
  { name: '中秋节', nameKey: 'holiday.name.midAutumn', date: '2027-09-15' },
  { name: '国庆节', nameKey: 'holiday.name.nationalDay', date: '2027-10-01' }
]

/**
 * 节日名展示助手（AK 批）：nameKey 优先经 t 解析，缺省回退中文 name。
 * 与 constants/share.ts 的 tagText 同范式；渲染点统一走本助手，勿直接读 h.name。
 */
export const holidayName = (
  h: Holiday | undefined | null,
  t: (key: string) => string,
): string => (h ? (h.nameKey ? t(h.nameKey) : h.name) : '')

/** 已收录年份（升序）。消费方对未收录年份须降级提示，不得硬编规则外推 */
export const HOLIDAY_YEARS = [...new Set(HOLIDAYS.map((h) => Number(h.date.slice(0, 4))))].sort(
  (a, b) => a - b
)

/**
 * 指定年份的「日期 → 节假日」索引（含假日当天与全部 restDays）。
 * 补班日（workDays）不属于休息，不落索引。区间遍历用它做 O(1) 查询。
 */
export function buildHolidayIndex(year: number): Map<string, Holiday> {
  const index = new Map<string, Holiday>()
  for (const holiday of HOLIDAYS) {
    if (Number(holiday.date.slice(0, 4)) !== year) continue
    index.set(holiday.date, holiday)
    for (const rest of holiday.restDays ?? []) index.set(rest, holiday)
  }
  return index
}

/** 判断某日期（YYYY-MM-DD）是否为调休口径的工作日（遍历当年全部假日条目） */
export function isTiaoxiuWorkday(date: string): boolean {
  const day = new Date(`${date}T00:00:00`).getDay()
  const isWeekend = day === 0 || day === 6
  const yearHolidays = HOLIDAYS.filter((h) => h.date.slice(0, 4) === date.slice(0, 4))
  const isRest = yearHolidays.some((h) => h.restDays?.includes(date))
  const isExtraWork = yearHolidays.some((h) => h.workDays?.includes(date))
  return isExtraWork || (!isWeekend && !isRest)
}
