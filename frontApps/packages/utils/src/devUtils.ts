/** 开发环境辅助:dev 下执行/返回函数值,否则静默(false) */
export const isDev = (a: any) => {
  if (process.env.NODE_ENV === 'development') {
    return typeof a === 'function' ? a() : a
  }
  return false
}
