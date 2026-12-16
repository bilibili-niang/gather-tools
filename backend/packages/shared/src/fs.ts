import fs from 'fs';

/**
 * 确保目录存在；不存在时递归创建。
 *
 * @param dirPath 目标目录路径
 */
export const ensureDirSync = (dirPath: string): void => {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
};
