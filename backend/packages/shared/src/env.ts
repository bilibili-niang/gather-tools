/**
 * 判断当前运行环境是否为开发态。
 * 当 NODE_ENV 为空、development 或 local 时返回 true。
 */
export const isDevelopmentEnv = (): boolean =>
  !process.env.NODE_ENV || process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'local';

/**
 * 获取 Windows 应用数据目录路径。
 * 当 APPDATA 不存在时，回退到 /tmp。
 */
export const getWindowsAppDataPath = (): string => process.env.APPDATA || '/tmp';
