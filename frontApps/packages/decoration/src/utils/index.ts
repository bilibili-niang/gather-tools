export const withUnit = (value?: number) => {
  if (value === undefined || value === null || Number.isNaN(value)) {
    return undefined
  }
  return `${value}rem`
}

export * from './date'
export * from './json'
// px2rem 与 json 存在同名导出（saveAsJSONFile/importJSONFile），跳过星号导入避免冲突
// 如需 px2rem 能力请直接引用 './px2rem'