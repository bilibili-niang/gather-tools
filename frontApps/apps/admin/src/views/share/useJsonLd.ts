/**
 * JSON-LD 结构化数据注入 composable（2026-11-03 抽取，R10 SEO）
 *
 * work 作品页 / detail 详情页两处同构的「watch 数据源 → 清旧节点 → 组装 schema →
 * 注入 <script type="application/ld+json"> → 卸载清理」收敛于此；
 * schema 组装差异由 build 回调保留各页口径（work 聚合 aggregateRating /
 * detail 按 tmdbMeta.mediaType 推导）。build 返回 null 或 ld.name 为空时不注入。
 * 须在 setup 同步上下文中调用（内部使用 watch + onBeforeUnmount）。
 */
import { onBeforeUnmount, watch, type WatchSource } from "vue";

interface JsonLdOptions<T> {
  /** 响应式数据源（ref / computed / getter） */
  source: WatchSource<T>;
  /** 注入节点 id（同页唯一；数据变化时先移除旧节点再重注入） */
  elementId: string;
  /** schema 组装（页面口径）：无数据时返回 null 不注入 */
  build: (value: T) => Record<string, unknown> | null;
}

export function useJsonLd<T>({ source, elementId, build }: JsonLdOptions<T>) {
  const removeLd = () => document.getElementById(elementId)?.remove();
  watch(source, (value) => {
    removeLd();
    const ld = build(value);
    if (!ld?.name) return;
    const el = document.createElement("script");
    el.type = "application/ld+json";
    el.id = elementId;
    el.textContent = JSON.stringify(ld);
    document.head.appendChild(el);
  });
  onBeforeUnmount(removeLd);
}
