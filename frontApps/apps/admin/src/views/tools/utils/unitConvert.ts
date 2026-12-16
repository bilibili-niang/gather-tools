// 单位换算内核（W2 转换器家族共用，纯函数）
// 设计：每个单位组定一个基准单位，各单位持「到基准的系数」，换算 = value * fromFactor / toFactor

export interface UnitDef {
  key: string
  /** i18n key（消费方用 t() 渲染） */
  nameKey: string
  /** 1 该单位 = factor 个基准单位 */
  factor: number
}

export interface UnitGroup {
  /** 组标识（页面传参用） */
  key: 'length' | 'mass' | 'area' | 'energy'
  /** i18n key */
  titleKey: string
  /** 基准单位 i18n key */
  baseLabelKey: string
  units: UnitDef[]
}

export const UNIT_GROUPS: Record<UnitGroup['key'], UnitGroup> = {
  length: {
    key: 'length',
    titleKey: 'tools.ui.utils.unit.group.length',
    baseLabelKey: 'tools.ui.utils.unit.base.length',
    units: [
      { key: 'nm', nameKey: 'tools.ui.utils.unit.length.nm', factor: 1e-9 },
      { key: 'um', nameKey: 'tools.ui.utils.unit.length.um', factor: 1e-6 },
      { key: 'mm', nameKey: 'tools.ui.utils.unit.length.mm', factor: 1e-3 },
      { key: 'cm', nameKey: 'tools.ui.utils.unit.length.cm', factor: 1e-2 },
      { key: 'dm', nameKey: 'tools.ui.utils.unit.length.dm', factor: 0.1 },
      { key: 'm', nameKey: 'tools.ui.utils.unit.length.m', factor: 1 },
      { key: 'km', nameKey: 'tools.ui.utils.unit.length.km', factor: 1000 },
      { key: 'in', nameKey: 'tools.ui.utils.unit.length.in', factor: 0.0254 },
      { key: 'ft', nameKey: 'tools.ui.utils.unit.length.ft', factor: 0.3048 },
      { key: 'yd', nameKey: 'tools.ui.utils.unit.length.yd', factor: 0.9144 },
      { key: 'mi', nameKey: 'tools.ui.utils.unit.length.mi', factor: 1609.344 },
      { key: 'nmi', nameKey: 'tools.ui.utils.unit.length.nmi', factor: 1852 },
      { key: 'li', nameKey: 'tools.ui.utils.unit.length.li', factor: 500 },
      { key: 'zhang', nameKey: 'tools.ui.utils.unit.length.zhang', factor: 10 / 3 },
      { key: 'chi', nameKey: 'tools.ui.utils.unit.length.chi', factor: 1 / 3 },
      { key: 'cun', nameKey: 'tools.ui.utils.unit.length.cun', factor: 1 / 30 }
    ]
  },
  mass: {
    key: 'mass',
    titleKey: 'tools.ui.utils.unit.group.mass',
    baseLabelKey: 'tools.ui.utils.unit.base.mass',
    units: [
      { key: 'mg', nameKey: 'tools.ui.utils.unit.mass.mg', factor: 1e-6 },
      { key: 'g', nameKey: 'tools.ui.utils.unit.mass.g', factor: 1e-3 },
      { key: 'kg', nameKey: 'tools.ui.utils.unit.mass.kg', factor: 1 },
      { key: 't', nameKey: 'tools.ui.utils.unit.mass.t', factor: 1000 },
      { key: 'oz', nameKey: 'tools.ui.utils.unit.mass.oz', factor: 0.028349523125 },
      { key: 'lb', nameKey: 'tools.ui.utils.unit.mass.lb', factor: 0.45359237 },
      { key: 'jin', nameKey: 'tools.ui.utils.unit.mass.jin', factor: 0.5 },
      { key: 'liang', nameKey: 'tools.ui.utils.unit.mass.liang', factor: 0.05 },
      { key: 'qian', nameKey: 'tools.ui.utils.unit.mass.qian', factor: 0.005 },
      { key: 'ct', nameKey: 'tools.ui.utils.unit.mass.ct', factor: 0.0002 }
    ]
  },
  area: {
    key: 'area',
    titleKey: 'tools.ui.utils.unit.group.area',
    baseLabelKey: 'tools.ui.utils.unit.base.area',
    units: [
      { key: 'mm2', nameKey: 'tools.ui.utils.unit.area.mm2', factor: 1e-6 },
      { key: 'cm2', nameKey: 'tools.ui.utils.unit.area.cm2', factor: 1e-4 },
      { key: 'm2', nameKey: 'tools.ui.utils.unit.area.m2', factor: 1 },
      { key: 'ha', nameKey: 'tools.ui.utils.unit.area.ha', factor: 10000 },
      { key: 'km2', nameKey: 'tools.ui.utils.unit.area.km2', factor: 1e6 },
      { key: 'in2', nameKey: 'tools.ui.utils.unit.area.in2', factor: 0.00064516 },
      { key: 'ft2', nameKey: 'tools.ui.utils.unit.area.ft2', factor: 0.09290304 },
      { key: 'mu', nameKey: 'tools.ui.utils.unit.area.mu', factor: 2000 / 3 },
      { key: 'acre', nameKey: 'tools.ui.utils.unit.area.acre', factor: 4046.8564224 }
    ]
  },
  energy: {
    key: 'energy',
    titleKey: 'tools.ui.utils.unit.group.energy',
    baseLabelKey: 'tools.ui.utils.unit.base.energy',
    units: [
      { key: 'j', nameKey: 'tools.ui.utils.unit.energy.j', factor: 1 },
      { key: 'kj', nameKey: 'tools.ui.utils.unit.energy.kj', factor: 1000 },
      { key: 'cal', nameKey: 'tools.ui.utils.unit.energy.cal', factor: 4.184 },
      { key: 'kcal', nameKey: 'tools.ui.utils.unit.energy.kcal', factor: 4184 },
      { key: 'wh', nameKey: 'tools.ui.utils.unit.energy.wh', factor: 3600 },
      { key: 'kwh', nameKey: 'tools.ui.utils.unit.energy.kwh', factor: 3.6e6 },
      { key: 'btu', nameKey: 'tools.ui.utils.unit.energy.btu', factor: 1055.05585262 },
      { key: 'ftlb', nameKey: 'tools.ui.utils.unit.energy.ftlb', factor: 1.3558179483314 }
    ]
  }
}

/** 组内单位换算（纯函数） */
export function convertUnit(value: number, group: UnitGroup, fromKey: string, toKey: string): number {
  const from = group.units.find((u) => u.key === fromKey)
  const to = group.units.find((u) => u.key === toKey)
  if (!from || !to) return NaN
  return (value * from.factor) / to.factor
}

// —— 温标换算（非线性，独立处理；摄氏为枢纽）——

export interface TemperatureScale {
  key: string
  /** i18n key（消费方用 t() 渲染） */
  nameKey: string
  /** 摄氏 → 该温标 */
  fromCelsius: (c: number) => number
  /** 该温标 → 摄氏 */
  toCelsius: (v: number) => number
}

export const TEMPERATURE_SCALES: TemperatureScale[] = [
  { key: 'c', nameKey: 'tools.ui.utils.temp.c', fromCelsius: (c) => c, toCelsius: (v) => v },
  { key: 'f', nameKey: 'tools.ui.utils.temp.f', fromCelsius: (c) => c * 1.8 + 32, toCelsius: (v) => (v - 32) / 1.8 },
  { key: 'k', nameKey: 'tools.ui.utils.temp.k', fromCelsius: (c) => c + 273.15, toCelsius: (v) => v - 273.15 },
  { key: 'r', nameKey: 'tools.ui.utils.temp.r', fromCelsius: (c) => (c + 273.15) * 1.8, toCelsius: (v) => v / 1.8 - 273.15 },
  { key: 'de', nameKey: 'tools.ui.utils.temp.de', fromCelsius: (c) => (100 - c) * 1.5, toCelsius: (v) => 100 - v / 1.5 },
  { key: 'n', nameKey: 'tools.ui.utils.temp.n', fromCelsius: (c) => c * 33 / 100, toCelsius: (v) => v * 100 / 33 },
  { key: 're', nameKey: 'tools.ui.utils.temp.re', fromCelsius: (c) => c * 1.25, toCelsius: (v) => v / 1.25 }
]

/** 温标互转（经摄氏枢纽） */
export function convertTemperature(value: number, fromKey: string, toKey: string): number {
  const from = TEMPERATURE_SCALES.find((s) => s.key === fromKey)
  const to = TEMPERATURE_SCALES.find((s) => s.key === toKey)
  if (!from || !to) return NaN
  return to.fromCelsius(from.toCelsius(value))
}
