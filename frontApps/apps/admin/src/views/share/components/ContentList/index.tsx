import { computed, defineComponent, nextTick, PropType, ref, watch } from "vue";
import { tmdbImageUrl, bridgeT } from "@pkg/utils";
import { FileTree, isPlayableVideoNode } from "@pkg/core";
import { comparePartItems, formatBytes, parsePartLabel } from "../../detail/utils";
import "./index.scss";

/** evidence 命中的影片信息（详情接口 worksFilms 元素的相关字段） */
export interface ContentWork {
  title: string;
  posterPath: string | null;
  overview?: string | null;
  year?: number | null;
  voteAverage?: number | null;
  /** 条目季号（tv 季条目；0/undefined=无季概念）——季号语义匹配用 */
  seasonNumber?: number | null;
  /** share_film_map.evidence.paths 原样（相对分享根的路径，"/" 连接）；主绑定边为 [] */
  itemPaths?: string[];
}

interface ContentItem {
  /** 唯一键（相对路径） */
  key: string;
  name: string;
  isDir: boolean;
  depth: number;
  /** 文件自身大小 / 文件夹子树聚合大小 */
  size: number;
  /** 文件夹内含文件数（文件项为 1） */
  fileCount: number;
  partLabel: string | null;
  /** 同部号多项时的版本后缀（"版本2" / ""） */
  versionSuffix: string;
  /** 平台文件 ID（视频行在线播放定位用；旧树缓存可能缺） */
  fid: string | null;
  work: ContentWork | null;
  children: ContentItem[];
}

/** 递归聚合文件夹体积与文件数 */
function aggregate(node: { children?: any[] }): { size: number; fileCount: number } {
  let size = 0;
  let fileCount = 0;
  for (const child of node.children ?? []) {
    if (child.type === "dir") {
      const sub = aggregate(child);
      size += sub.size;
      fileCount += sub.fileCount;
    } else {
      size += Number(child.size) || 0;
      fileCount += 1;
    }
  }
  return { size, fileCount };
}

/**
 * 文件树 → 内容清单项（T1.3）：
 * 文件夹与文件各一项；path 为相对分享根的路径（不含根名）。
 * 条目匹配（works 叠加）双策略——识别产物的 evidence.paths 形态因批次而异：
 *  1. 精确/尾部对齐：paths 为逐文件路径时（可能多带根名段），按段尾部对齐树路径命中文件行；
 *  2. 目录归属：paths 为目录/区间折叠（如 "飞出个未来-S09/[1]-...S09E01.mp4 ~ S09E13.mp4"）时，
 *     按「树首层目录名出现在证据路径段中」把条目归属到该目录行（季卡片场景）。
 */
function normalizeEvidencePath(p: string): string[] {
  // 剥 [n] 计数标记；区间折叠取首文件段
  const cleaned = p.replace(/\[\d+\]/g, "");
  const first = cleaned.split(/\s*~\s*/)[0];
  return first.split("/").filter(Boolean);
}

/** 从名称提季号（S01 / Season 01 / 第1季——识别证据与树目录命名脱节时的语义键） */
function extractSeasonNo(name: string): number | null {
  const m = /(?:^|[^a-z0-9])(?:S|Season\s*|第)(\d{1,3})(?:季|部)?(?=$|[^a-z0-9])/i.exec(name);
  return m ? Number(m[1]) : null;
}

function buildItems(root: any, works: ContentWork[]): ContentItem[] {
  // 条目认领：每条证据路径只认领**一个最深命中节点**（对象引用为键，每节点至多一张卡）——
  // 修复：此前「目录名包含即挂卡」会在嵌套同名目录的每一层重复挂同一张卡。
  const nodeWork = new Map<any, ContentWork>();
  const claim = (node: any, w: ContentWork): boolean => {
    if (!node || node === root || nodeWork.has(node)) return false;
    nodeWork.set(node, w);
    return true;
  };
  // 多起点下行：从证据段序列的每个位置尝试沿树下行，取命中段数最多（最具体）的节点
  const deepestHit = (segs: string[]): any => {
    let best: any = null;
    let bestDepth = 0;
    for (let start = 0; start < segs.length; start += 1) {
      let cur = root;
      let depth = 0;
      for (let i = start; i < segs.length; i += 1) {
        const child = (cur.children ?? []).find((c: any) => String(c.name ?? "") === segs[i]);
        if (!child) break;
        cur = child;
        depth += 1;
      }
      if (depth > bestDepth) {
        best = cur;
        bestDepth = depth;
      }
    }
    return best;
  };
  // 季号归属（字面名脱节时的语义匹配）：LLM 证据常写 Season 01，网盘树目录却是 XX-S01——
  // 证据段提季号 / 条目自带 seasonNumber → 同季号的目录挂该条目
  const workBySeasonNo = new Map<number, ContentWork>();
  for (const w of works) {
    if (w.seasonNumber != null && w.seasonNumber > 0 && !workBySeasonNo.has(w.seasonNumber)) {
      workBySeasonNo.set(w.seasonNumber, w);
    }
    for (const p of w.itemPaths ?? []) {
      if (typeof p !== "string" || !p) continue;
      for (const seg of normalizeEvidencePath(p)) {
        const sn = extractSeasonNo(seg);
        if (sn != null && !workBySeasonNo.has(sn)) workBySeasonNo.set(sn, w);
      }
    }
  }
  for (const w of works) {
    for (const p of w.itemPaths ?? []) {
      if (typeof p !== "string" || !p) continue;
      const segs = normalizeEvidencePath(p);
      if (!segs.length) continue;
      const hit = deepestHit(segs);
      if (hit) {
        claim(hit, w);
        continue;
      }
      // 字面下行全 miss → 季号兜底：树中同季号目录挂该条目
      for (const sn of new Set(segs.map((seg) => extractSeasonNo(seg)).filter((n): n is number => n != null))) {
        const seasonWork = w.seasonNumber != null && w.seasonNumber > 0 ? w : workBySeasonNo.get(sn) ?? w;
        const walk = (node: any): boolean => {
          for (const child of node.children ?? []) {
            if (child.type === "dir" && extractSeasonNo(String(child.name ?? "")) === sn && claim(child, seasonWork)) {
              return true;
            }
            if (walk(child)) return true;
          }
          return false;
        };
        if (walk(root)) break;
      }
    }
  }
  const build = (node: any, ancestors: string[], depth: number): ContentItem[] => {
    const items: ContentItem[] = (node.children ?? []).map((child: any) => {
      const path = [...ancestors, child.name].join("/");
      const isDir = child.type === "dir";
      const children = isDir ? build(child, [...ancestors, child.name], depth + 1) : [];
      // 文件夹取子树聚合；文件取自身 size（文件无 children，聚合会得 0）
      const agg = isDir ? aggregate(child) : { size: Number(child.size) || 0, fileCount: 1 };
      return {
        key: path,
        name: String(child.name ?? ""),
        isDir,
        depth,
        size: agg.size,
        fileCount: agg.fileCount,
        partLabel: parsePartLabel(String(child.name ?? "")),
        versionSuffix: "",
        fid: typeof child.fid === "string" && child.fid ? child.fid : null,
        work: nodeWork.get(child) ?? null,
        children,
      } satisfies ContentItem;
    });
    items.sort((a, b) =>
      comparePartItems({ name: a.name, partLabel: a.partLabel }, { name: b.name, partLabel: b.partLabel }),
    );
    // 同一父级内号重复（同部多版本）：按排序后出现次序追加 版本N 后缀
    const labelCount = new Map<string, number>();
    for (const item of items) {
      if (!item.partLabel) continue;
      const seen = (labelCount.get(item.partLabel) ?? 0) + 1;
      labelCount.set(item.partLabel, seen);
      if (seen > 1) item.versionSuffix = bridgeT("sharePublic.card.list.versionN", { n: seen });
    }
    return items;
  };
  // 根层唯一文件直接作树根（2026-10-09 后端不包合成目录壳）：以该文件为唯一清单项
  if (root?.type === "file") {
    return [
      {
        key: String(root.name ?? ""),
        name: String(root.name ?? ""),
        isDir: false,
        depth: 0,
        size: Number(root.size) || 0,
        fileCount: 1,
        partLabel: parsePartLabel(String(root.name ?? "")),
        versionSuffix: "",
        fid: typeof root.fid === "string" && root.fid ? root.fid : null,
        work: nodeWork.get(root) ?? null,
        children: [],
      } satisfies ContentItem,
    ];
  }
  return build(root, [], 0);
}

function countAll(items: ContentItem[]): { total: number; files: number; size: number } {
  let total = 0;
  let files = 0;
  let size = 0;
  for (const item of items) {
    total += 1;
    if (item.isDir) {
      const sub = countAll(item.children);
      total += sub.total;
      files += sub.files;
      size += sub.size;
    } else {
      files += 1;
      size += item.size;
    }
  }
  return { total, files, size };
}

/** 单行（文件夹可折叠；文件带部号徽章与 evidence 命中的影视信息行） */
const ContentRow = defineComponent({
  name: "ShareContentRow",
  props: {
    item: { type: Object as PropType<ContentItem>, required: true },
    collapsed: { type: Object as PropType<Set<string>>, required: true },
    /** 传入后视频文件行显示在线播放钮 */
    onPlayFile: { type: Function as PropType<(item: ContentItem) => void>, default: null },
    /** 播放地址预取（2026-10-17 方案B）：hover/按下播放钮时提前发起 play-url 请求 */
    onPlayPrefetch: { type: Function as PropType<(item: ContentItem) => void>, default: null },
    /** 资源所属网盘平台（播放钮平台白名单判定用） */
    platform: { type: String as PropType<string | null>, default: null },
    /** 播放历史高亮：当前观看集的 fid（行加高亮标识） */
    highlightFid: { type: String as PropType<string | null>, default: null },
  },
  emits: ["toggle"],
  setup(props, { emit }) {
    return () => {
      const item = props.item;
      const isCollapsed = props.collapsed.has(item.key);
      const work = item.work;
      const playable =
        !!props.onPlayFile &&
        !item.isDir &&
        !!item.fid &&
        isPlayableVideoNode({ name: item.name, type: "file", fid: item.fid }, props.platform);
      return (
        <li class="share-detail__content-node">
          {item.isDir ? (
            <button
              type="button"
              class="share-detail__content-row share-detail__content-row--dir"
              aria-expanded={!isCollapsed}
              onClick={() => emit("toggle", item.key)}
            >
              <span class="share-detail__content-chevron" aria-hidden="true">
                {isCollapsed ? "▸" : "▾"}
              </span>
              <span class="share-detail__content-name" title={item.name}>{item.name}</span>
              {item.partLabel && <span class="share-detail__content-badge">{item.partLabel}</span>}
              <span class="share-detail__content-meta">
                {bridgeT("sharePublic.card.list.fileCountN", { n: item.fileCount, size: formatBytes(item.size) })}
              </span>
            </button>
          ) : (
            <div
              class={{
                "share-detail__content-row": true,
                "share-detail__content-row--file": true,
                "share-detail__content-row--current": !!item.fid && item.fid === props.highlightFid,
              }}
              data-fid={item.fid ?? undefined}
            >
              <span class="share-detail__content-name" title={item.name}>{item.name}</span>
              {item.partLabel && <span class="share-detail__content-badge">{item.partLabel}</span>}
              {item.versionSuffix && <span class="share-detail__content-version">{item.versionSuffix}</span>}
              <span class="share-detail__content-meta">{formatBytes(item.size)}</span>
              {playable && (
                <button
                  type="button"
                  class="share-detail__content-play"
                  aria-label={bridgeT("sharePublic.card.list.playAria", { name: item.name })}
                  title={bridgeT("sharePublic.card.onlinePlay")}
                  onMouseenter={() => props.onPlayPrefetch?.(item)}
                  onPointerdown={() => props.onPlayPrefetch?.(item)}
                  onClick={() => props.onPlayFile!(item)}
                >
                  <span class="share-detail__content-play-triangle" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
          {work && (
            <div class="share-detail__content-work">
              {work.posterPath ? (
                <img
                  class="share-detail__content-work-poster"
                  src={tmdbImageUrl(work.posterPath) ?? ""}
                  alt={bridgeT("sharePublic.card.res.posterAlt", { title: work.title })}
                  loading="lazy"
                />
              ) : (
                <span class="share-detail__content-work-poster share-detail__content-work-poster--empty" aria-hidden="true">
                  {bridgeT("sharePublic.card.list.noPoster")}
                </span>
              )}
              <span class="share-detail__content-work-body">
                <span class="share-detail__content-work-title">{work.title}</span>
                {(work.year != null || work.voteAverage != null) && (
                  <span class="share-detail__content-work-meta">
                    {work.year != null ? <span>{work.year}</span> : null}
                    {work.voteAverage != null ? <span>{bridgeT("sharePublic.card.list.scoreN", { v: Number(work.voteAverage).toFixed(1) })}</span> : null}
                  </span>
                )}
                {work.overview && <span class="share-detail__content-work-overview">{work.overview}</span>}
              </span>
            </div>
          )}
          {item.isDir && !isCollapsed && item.children.length > 0 && (
            <ul class="share-detail__content-children">
              {item.children.map((child) => (
                <ContentRow
                  key={child.key}
                  item={child}
                  collapsed={props.collapsed}
                  onPlayFile={props.onPlayFile}
                  onPlayPrefetch={props.onPlayPrefetch}
                  platform={props.platform}
                  highlightFid={props.highlightFid}
                  onToggle={(key: string) => emit("toggle", key)}
                />
              ))}
            </ul>
          )}
        </li>
      );
    };
  },
});

/**
 * 内容清单（0922 T1.3）：替代原「包含作品」works 聚合卡——
 * 按文件树条目平铺展示，部号/集号从名称解析，evidence 命中的条目带影视信息行；
 * 底部保留「原始树视图」折叠入口（复用 FileTree）。
 */
export default defineComponent({
  name: "ShareContentList",
  components: { FileTree, ContentRow },
  props: {
    tree: { type: Object as PropType<any>, default: null },
    works: { type: Array as PropType<ContentWork[]>, default: () => [] },
    truncated: { type: Boolean, default: false },
    /** 传入后视频文件行显示在线播放钮（详情页接线：调播放地址接口 → 弹窗播放） */
    onPlayFile: { type: Function as PropType<(item: ContentItem) => void>, default: null },
    /** 播放地址预取（2026-10-17 方案B）：hover/按下播放钮时提前发起 play-url 请求 */
    onPlayPrefetch: { type: Function as PropType<(item: ContentItem) => void>, default: null },
    /** 资源所属网盘平台（播放钮平台白名单判定用） */
    platform: { type: String as PropType<string | null>, default: null },
    /** 播放历史高亮：当前观看集的 fid（高亮行 + 自动展开祖先 + 滚动定位） */
    highlightFid: { type: String as PropType<string | null>, default: null },
  },
  setup(props) {
    // ---- 清单派生：文件树 → 清单项 / 全量统计 ----
    const showRawTree = ref(false);

    const items = computed(() => (props.tree ? buildItems(props.tree, props.works ?? []) : []));
    const stats = computed(() => countAll(items.value));

    // ---- 折叠态：移动端首次进入默认折叠深层目录（桌面全展开，用户手动状态保持）----
    // 移动端首屏默认折叠根层以下目录：大剧集树全展开动辄数千 px（实测 95 项 6137px），
    // 手机上无论小窗内滚还是拉长页都难浏览；折叠后按季下钻两击到达。桌面宽屏保持全展开。
    // 仅初始化判定一次，不做断点监听——用户手动展开的状态在切换选中资源后保持
    const initialCollapsed = new Set<string>();
    if (window.matchMedia("(max-width: 768px)").matches) {
      const collect = (list: ContentItem[]) => {
        for (const item of list) {
          if (!item.isDir) continue;
          if (item.depth >= 1) initialCollapsed.add(item.key);
          collect(item.children);
        }
      };
      collect(items.value);
    }
    const collapsed = ref<Set<string>>(initialCollapsed);

    // ---- 播放历史高亮：按 fid 展开祖先目录并滚动定位（watch items/fid）----
    // 播放历史高亮（2026-10-19）：按 fid 找到当前集行，展开其全部祖先目录并滚动到可见。
    // items 异步构建完成后再执行一次即可（fid 变化仅来自重新进入页面）
    const locateHighlight = (list: ContentItem[], fid: string): ContentItem[] | null => {
      for (const item of list) {
        if (item.fid === fid) return [item];
        if (item.isDir) {
          const sub = locateHighlight(item.children, fid);
          if (sub) return [item, ...sub];
        }
      }
      return null;
    };
    watch(
      [items, () => props.highlightFid],
      ([, fid]) => {
        if (!fid) return;
        const chain = locateHighlight(items.value, fid);
        if (!chain || chain.length < 2) return; // 根层文件无需展开
        const next = new Set(collapsed.value);
        for (const node of chain.slice(0, -1)) next.delete(node.key);
        collapsed.value = next;
        void nextTick(() => {
          document
            .querySelector(`[data-fid="${CSS.escape(fid)}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
        });
      },
      { immediate: true },
    );

    const toggleFolder = (key: string) => {
      const next = new Set(collapsed.value);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      collapsed.value = next;
    };

    return () => (
      <section class="share-detail__content-list">
        <div class="share-detail__section-heading">
          <span>{bridgeT("sharePublic.card.list.contentTitle")}</span>
          <button type="button" class="share-detail__content-raw-toggle" onClick={() => (showRawTree.value = !showRawTree.value)}>
            {showRawTree.value ? bridgeT("sharePublic.card.list.rawTreeHide") : bridgeT("sharePublic.card.list.rawTree")}
          </button>
        </div>
        {!props.tree ? (
          <div class="share-detail__tree-empty">{bridgeT("sharePublic.card.list.treeEmpty")}</div>
        ) : (
          <>
            <div class="share-detail__tree-summary">
              <span>
                {bridgeT("sharePublic.card.list.treeStats", { total: stats.value.total, files: stats.value.files })}
              </span>
              <span>{formatBytes(stats.value.size)}</span>
            </div>
            {props.truncated && <p class="share-detail__tree-notice">{bridgeT("sharePublic.card.list.treeNotice")}</p>}
            {items.value.length > 0 ? (
              <ul class="share-detail__content-nodes">
                {items.value.map((item) => (
                  <ContentRow key={item.key} item={item} collapsed={collapsed.value} onPlayFile={props.onPlayFile} onPlayPrefetch={props.onPlayPrefetch} platform={props.platform} highlightFid={props.highlightFid} onToggle={toggleFolder} />
                ))}
              </ul>
            ) : (
              <div class="share-detail__tree-empty">{bridgeT("sharePublic.card.list.treeBlank")}</div>
            )}
            {showRawTree.value && (
              <div class="share-detail__tree-scroll">
                <FileTree
                  node={props.tree}
                  platform={props.platform}
                  onPlayFile={
                    props.onPlayFile
                      ? (node: any) => {
                          const path = String(node.name ?? "");
                          props.onPlayFile!({
                            key: path,
                            name: path,
                            isDir: false,
                            depth: 0,
                            size: Number(node.size) || 0,
                            fileCount: 1,
                            partLabel: null,
                            versionSuffix: "",
                            fid: typeof node.fid === "string" && node.fid ? node.fid : null,
                            work: null,
                            children: [],
                          });
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </>
        )}
      </section>
    );
  },
});
