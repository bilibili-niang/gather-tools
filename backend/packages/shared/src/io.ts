import fs from 'fs';
import path from 'path';
import { ensureDirSync } from './fs';

/**
 * 同步阻塞等待指定毫秒，用于短暂重试退避。
 *
 * @param ms 等待时长（毫秒）
 */
const sleepSync = (ms: number): void => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    // intentional sync wait for retry
  }
};

/**
 * 以“先写临时文件再重命名”的方式同步写入文件，尽量保证原子性。
 * 在 Windows 等平台上遇到占用错误时会按次数重试，并在必要时降级为直接写入。
 *
 * @param filePath 目标文件路径
 * @param data 写入内容
 * @param maxRetries 可重试次数
 * @throws Error 写入失败且重试后仍无法恢复时抛出
 */
export const writeFileAtomicSync = (filePath: string, data: Buffer | string, maxRetries = 5): void => {
  ensureDirSync(path.dirname(filePath));

  const tempPath = `${filePath}.tmp`;
  let lastError: unknown;

  for (let i = 0; i <= maxRetries; i++) {
    try {
      fs.writeFileSync(tempPath, data);
      fs.renameSync(tempPath, filePath);
      return;
    } catch (error: any) {
      lastError = error;
      const code = error?.code;
      const retriable = code === 'UNKNOWN' || code === 'EPERM' || code === 'EACCES' || code === 'EBUSY';

      if (!retriable || i === maxRetries) {
        if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
          try {
            fs.writeFileSync(filePath, data);
            if (fs.existsSync(tempPath)) {
              try {
                fs.unlinkSync(tempPath);
              } catch {
                // ignore cleanup errors
              }
            }
            return;
          } catch {
            // fallback failed
          }
        }

        if (fs.existsSync(tempPath)) {
          try {
            fs.unlinkSync(tempPath);
          } catch {
            // ignore cleanup errors
          }
        }
        throw error;
      }

      sleepSync(50 * (i + 1));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to write file atomically');
};

/**
 * 将对象序列化为 JSON，并以原子写方式同步落盘。
 *
 * @param filePath 目标 JSON 文件路径
 * @param value 待序列化数据
 * @param space JSON 缩进空格数
 */
export const writeJsonAtomicSync = (filePath: string, value: unknown, space = 2): void => {
  writeFileAtomicSync(filePath, JSON.stringify(value, null, space));
};
