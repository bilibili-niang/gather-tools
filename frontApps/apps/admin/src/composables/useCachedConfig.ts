/**
 * 配置类数据源的「本地持久化 + 后台静默刷新（SWR）」通用封装
 *
 * 适用：字典/标签/平台/下拉选项这类「变更多、体量小、失败可降级」的配置数据。
 * 目标：首帧从 localStorage 同步水合（零请求零骨架），挂载后后台静默刷新，
 *       成功则无感替换并回写缓存，失败保留旧值不弹提示。
 *
 * 设计取舍：
 * - fetcher 由调用方传入，且必须是**静默版**（失败返回 null，不挂 reqToast），
 *   否则后台刷新失败会弹 toast 打扰用户——静默是本 hook 的核心契约。
 * - validate 逐项校验，防旧版本/扩展写坏的脏数据进入响应式状态。
 * - key 自带版本：数据契约变更换 key 即让旧缓存自然失效，不做格式兼容。
 * - 并发去重：同 key 多调用方共用一次在途请求（模块级 Map）。
 * - 所有 storage 读写 try/catch：隐私模式/配额满静默降级为「无缓存」，不阻断页面。
 *
 * 用法见 .docs/12-15/过滤器数据源本地持久化与静默更新方案.md
 */
import { onMounted, ref, type Ref } from 'vue';

interface CacheEnvelope<T> {
  v: number;
  savedAt: number;
  data: T;
}

export interface UseCachedConfigOptions<T> {
  /** localStorage key（建议带版本后缀，契约变更即换 key） */
  key: string;
  /** 静默请求函数：成功返回数据，失败返回 null（不得弹 toast） */
  fetcher: () => Promise<T | null>;
  /** 结构校验：缓存与接口返回值都要过，失败走 fallback / 保留旧值 */
  validate: (value: unknown) => value is T;
  /** 无缓存且请求失败时的兜底值 */
  fallback: T;
  /** 缓存 envelope 版本，默认 1 */
  version?: number;
}

export interface UseCachedConfigReturn<T> {
  /** 当前数据（首帧可能来自缓存，随后被后台刷新无感替换） */
  data: Ref<T>;
  /** 是否已有可用数据（缓存命中即 true，接口首次返回也置 true） */
  loaded: Ref<boolean>;
  /** 后台刷新中（不用于首屏骨架，仅状态展示） */
  refreshing: Ref<boolean>;
  /** 手动触发刷新（与 onMounted 的自动刷新共享并发去重） */
  refresh: () => Promise<void>;
  /** 用外部数据（如页面快照）灌入 data；不写缓存、不触发请求 */
  seed: (value: T) => void;
}

/** 模块级并发去重表：同一 key 的在途刷新只发一次请求 */
const inflight = new Map<string, Promise<void>>();

export function useCachedConfig<T>(options: UseCachedConfigOptions<T>): UseCachedConfigReturn<T> {
  const { key, fetcher, validate, fallback, version = 1 } = options;

  /** 同步读缓存：结构/版本校验通过才认，损坏即清 */
  const readCache = (): T | null => {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(key);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const env = JSON.parse(raw) as CacheEnvelope<T>;
      if (!env || typeof env !== 'object' || env.v !== version) {
        localStorage.removeItem(key);
        return null;
      }
      if (!Number.isFinite(env.savedAt) || !validate(env.data)) {
        localStorage.removeItem(key);
        return null;
      }
      return env.data;
    } catch {
      try {
        localStorage.removeItem(key);
      } catch {
        /* 忽略 */
      }
      return null;
    }
  };

  /** 写缓存：失败静默（配额满/隐私模式），不影响内存态 */
  const writeCache = (value: T) => {
    try {
      const env: CacheEnvelope<T> = { v: version, savedAt: Date.now(), data: value };
      localStorage.setItem(key, JSON.stringify(env));
    } catch {
      /* 忽略 */
    }
  };

  const cached = readCache();
  const data = ref<T>((cached ?? fallback) as T) as Ref<T>;
  const loaded = ref(cached !== null);
  const refreshing = ref(false);

  const doRefresh = async (): Promise<void> => {
    refreshing.value = true;
    try {
      const next = await fetcher();
      // null = 请求失败：保留缓存旧值，不覆盖、不弹提示（静默契约）
      if (next === null) return;
      if (!validate(next)) return;
      data.value = next;
      loaded.value = true;
      writeCache(next);
    } catch {
      // fetcher 内部异常同样静默：配置是增强项，失败不能阻断页面
    } finally {
      refreshing.value = false;
    }
  };

  const refresh = (): Promise<void> => {
    const running = inflight.get(key);
    if (running) return running;
    const task = doRefresh().finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, task);
    return task;
  };

  const seed = (value: T) => {
    if (!validate(value)) return;
    data.value = value;
    loaded.value = true;
  };

  onMounted(() => {
    void refresh();
  });

  return { data, loaded, refreshing, refresh, seed };
}
