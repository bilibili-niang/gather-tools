/**
 * 夸克保存弹窗「最近使用目标文件夹」存取（纯函数模块，2026-10-14 工程化优化 C1 抽出以便单测）
 *
 * 浏览器 localStorage 持久化：`share-work:quark-save-dirs:v1`，最多 5 个、最新在前、按 fid 去重。
 * storage 参数化（默认 localStorage）以便 node 测试环境注入内存实现。
 */

export const RECENT_DIRS_KEY = 'share-work:quark-save-dirs:v1'
export const RECENT_DIRS_MAX = 5

export interface RecentDir {
  fid: string
  name: string
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** 读取最近使用列表（损坏/非法数据一律回落空数组，不抛错） */
export function loadRecentDirs(storage: StorageLike = localStorage): RecentDir[] {
  try {
    const list = JSON.parse(storage.getItem(RECENT_DIRS_KEY) || '[]')
    if (!Array.isArray(list)) return []
    return list.filter((d: any) => d && typeof d.fid === 'string' && typeof d.name === 'string')
  } catch {
    return []
  }
}

/** 记录一次使用：置顶 + 按 fid 去重 + 截断上限，返回更新后的列表（并写回 storage） */
export function rememberRecentDir(dir: RecentDir, storage: StorageLike = localStorage): RecentDir[] {
  const list = [dir, ...loadRecentDirs(storage).filter(d => d.fid !== dir.fid)].slice(0, RECENT_DIRS_MAX)
  storage.setItem(RECENT_DIRS_KEY, JSON.stringify(list))
  return list
}
