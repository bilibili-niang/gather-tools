import path from 'path';

/**
 * 判断目标路径是否位于指定基准目录内（包含目录本身）。
 *
 * @param targetPath 目标路径
 * @param baseDir 基准目录
 * @returns 目标路径在基准目录内时返回 true
 */
export const isPathInside = (targetPath: string, baseDir: string): boolean => {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(baseDir);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(`${resolvedBase}${path.sep}`);
};
