/**
 * C4/F9 图颜色注册表（单一权威）：G6 canvas 不吃 CSS 变量，
 * 深浅两套在 JS 侧定义；LegendPanel 与依赖图/符号图共用本表
 * （F9 铁律：图例色必须与图上实际颜色同源）。
 */
import type { ResolvedTheme } from './theme'

export interface GraphColorSet {
  unreachable: string
  dynamicSuspect: string
  reachable: string
  cycleEdge: string
  edge: string
}

const SETS: Record<ResolvedTheme, GraphColorSet> = {
  light: {
    unreachable: '#d4380d',
    dynamicSuspect: '#d48806',
    reachable: '#5b6b8c',
    cycleEdge: '#cf1322',
    edge: '#8897b0',
  },
  dark: {
    unreachable: '#ff9c6e',
    dynamicSuspect: '#ffc53d',
    reachable: '#8ca2c4',
    cycleEdge: '#ff7875',
    edge: '#5a6a85',
  },
}

export function graphColors(mode: ResolvedTheme): GraphColorSet {
  return SETS[mode]
}
