// 基准统计内核（W4 benchmark-builder）：测试组×测量值 → 统计对比，纯函数

export interface BenchSample {
  /** 组名 */
  group: string
  /** 各次测量耗时（ms） */
  values: number[]
}

export interface BenchGroupStats {
  group: string
  count: number
  mean: number
  median: number
  min: number
  max: number
  /** 相对最快组的倍率（1 = 最快） */
  relative: number
  /** 样本标准差 */
  stddev: number
}

const mean = (values: number[]): number => values.reduce((a, b) => a + b, 0) / values.length

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** 样本标准差（÷(n-1)；单样本无离散度记 0） */
const sampleStddev = (values: number[], meanValue: number): number => {
  if (values.length <= 1) return 0
  return Math.sqrt(values.reduce((acc, v) => acc + (v - meanValue) ** 2, 0) / (values.length - 1))
}

export function computeBenchmark(samples: BenchSample[]): BenchGroupStats[] {
  const valid = samples.filter((s) => s.group.trim() && s.values.length > 0)
  if (!valid.length) return []
  const fastest = Math.min(...valid.map((s) => mean(s.values)))
  return valid.map((s) => {
    const m = mean(s.values)
    return {
      group: s.group.trim(),
      count: s.values.length,
      mean: Number(m.toFixed(3)),
      median: Number(median(s.values).toFixed(3)),
      min: Math.min(...s.values),
      max: Math.max(...s.values),
      relative: Number((m / fastest).toFixed(2)),
      stddev: Number(sampleStddev(s.values, m).toFixed(3))
    }
  }).sort((a, b) => a.mean - b.mean)
}
