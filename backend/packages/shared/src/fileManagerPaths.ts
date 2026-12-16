import path from 'path';
import { isDevelopmentEnv, getWindowsAppDataPath } from './env';

/**
 * 获取文件管理服务的数据目录。
 * 开发环境下使用 server 源码目录推导 ../data，生产环境使用 APPDATA 下固定目录。
 *
 * @param serverSrcDirname 服务端 src 目录绝对路径，仅开发环境必填
 * @returns 数据目录绝对路径
 * @throws Error 开发环境未传入 serverSrcDirname 时抛出
 */
export const getFileManagerDataDir = (serverSrcDirname?: string): string => {
  if (isDevelopmentEnv()) {
    if (!serverSrcDirname) {
      throw new Error('Development mode requires serverSrcDirname to resolve data directory');
    }
    return path.resolve(serverSrcDirname, '../data');
  }

  return path.join(getWindowsAppDataPath(), 'super-utils', 'data');
};

/**
 * 获取文件管理服务 SQLite 数据库文件路径。
 *
 * @param serverSrcDirname 服务端 src 目录绝对路径，仅开发环境需要
 * @returns 数据库文件绝对路径
 */
export const getFileManagerDatabasePath = (serverSrcDirname?: string): string =>
  path.join(getFileManagerDataDir(serverSrcDirname), 'superutils.db');

/**
 * 获取文件管理服务配置文件路径。
 *
 * @returns 当前工作目录下的 config.json 绝对路径
 */
export const getFileManagerConfigPath = (): string => path.join(process.cwd(), 'config.json');
