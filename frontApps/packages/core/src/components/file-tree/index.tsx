import { defineComponent, PropType, ref } from "vue";
import { Icon, message } from "@pkg/ui";
import "./index.scss";

/** 资源文件树节点（后端 fileTree.tree 结构） */
export interface FileTreeNode {
  name: string;
  type: "dir" | "file";
  size?: number;
  children?: FileTreeNode[];
  /** 平台文件 ID（夸克等；树刷新时写入，在线播放定位用） */
  fid?: string;
}

/** 可在线播放的视频扩展名（树播放按钮判定；后端预览接口兜转码能力为准） */
const PLAYABLE_VIDEO_EXTS = new Set([
  "mp4", "mkv", "avi", "mov", "wmv", "flv", "webm", "m4v",
  "ts", "mpg", "mpeg", "rmvb", "rm", "3gp", "m2ts", "vob",
]);

/** 支持在线播放的网盘平台（播放链路按平台实现；当前仅夸克有 cookie 换 m3u8 链路） */
const PLAYABLE_PLATFORMS = new Set(["QUARK"]);

/** 文件节点是否可发起在线播放（平台在支持列表 + 有平台 fid + 视频扩展名） */
export const isPlayableVideoNode = (node: FileTreeNode, platform?: string | null): boolean => {
  if (!platform || !PLAYABLE_PLATFORMS.has(platform)) return false;
  if (node.type !== "file" || !node.fid) return false;
  const dot = node.name.lastIndexOf(".");
  if (dot < 0) return false;
  return PLAYABLE_VIDEO_EXTS.has(node.name.slice(dot + 1).toLowerCase());
};

/** 字节数 → 人类可读大小 */
const formatBytes = (value: number | null | undefined) => {
  if (!value || value < 0) return "大小未知";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(
    Math.floor(Math.log(value) / Math.log(1024)),
    units.length - 1,
  );
  const size = value / 1024 ** index;
  return `${size.toFixed(index === 0 ? 0 : 2)} ${units[index]}`;
};

// 单组件递归渲染：展开状态收敛为一个 Set，支持展开全部/收起全部（expose）
const FileTree = defineComponent({
  name: "FileTree",
  props: {
    node: {
      type: Object as PropType<FileTreeNode>,
      required: true,
    },
    /** 传入后视频文件行尾显示播放钮（详情页在线播放） */
    onPlayFile: {
      type: Function as PropType<(node: FileTreeNode) => void>,
      default: null,
    },
    /** 资源所属网盘平台（播放钮平台白名单判定用） */
    platform: {
      type: String as PropType<string | null>,
      default: null,
    },
  },
  setup(props, { expose }) {
    const ROOT_KEY = "node-0";

    const dirKeys: string[] = [];
    const collectDirKeys = (node: FileTreeNode, key: string) => {
      if (node.type !== "dir") return;
      dirKeys.push(key);
      (node.children || []).forEach((child, index) =>
        collectDirKeys(child, `${key}-${index}`),
      );
    };
    collectDirKeys(props.node, ROOT_KEY);

    // 默认全展开：通栏卡片下直接呈现完整内容，用户可一键收起
    const expandedKeys = ref(new Set<string>(dirKeys));

    const expandAll = () => {
      expandedKeys.value = new Set(dirKeys);
    };

    const collapseAll = () => {
      expandedKeys.value = new Set();
    };

    expose({ expandAll, collapseAll });

    const toggle = (key: string) => {
      const next = new Set(expandedKeys.value);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      expandedKeys.value = next;
    };

    // 单选选中态：点击行选中（高亮），再点同行取消；目录行选中同时展开/收起
    const selectedKey = ref<string | null>(null);
    const select = (key: string) => {
      selectedKey.value = selectedKey.value === key ? null : key;
    };

    // 行为统一入口：拖选文件名松开会合成 click——有选区时忽略，避免误触发选中/折叠
    const activateRow = (key: string, canExpand: boolean) => {
      const selection = window.getSelection();
      if (selection && selection.toString().length > 0) return;
      select(key);
      if (canExpand) toggle(key);
    };

    // 双击复制文件名（行内文字本就可拖选，双击是快捷路径）。
    // 选中反馈立即生效；剪贴板写入异步提示（权限被拒/挂起时不阻塞交互）
    const copyName = (node: FileTreeNode, key: string) => {
      selectedKey.value = key;
      navigator.clipboard
        .writeText(node.name)
        .then(() => message.success("文件名已复制"))
        .catch(() => message.error("复制失败，请手动选择复制"));
    };

    const renderNode = (node: FileTreeNode, key: string) => {
      const children = node.children || [];
      const isDirectory = node.type === "dir";
      const canExpand = isDirectory && children.length > 0;
      const expanded = expandedKeys.value.has(key);
      const selected = selectedKey.value === key;

      // 行用 div 而非 button：button 原生禁止拖选内部文字（用户无法复制文件名）；
      // role+tabindex+keydown 保留 button 的键盘可达性
      return (
        <div class="file-tree__branch" key={key}>
          <div
            role="button"
            tabindex={0}
            class={[
              "file-tree__row",
              {
                "file-tree__row--leaf": !canExpand,
                "file-tree__row--selected": selected,
              },
            ]}
            onClick={() => activateRow(key, canExpand)}
            onDblclick={() => copyName(node, key)}
            onKeydown={(e: KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                activateRow(key, canExpand);
              }
            }}
            aria-expanded={canExpand ? expanded : undefined}
            aria-selected={selected}
            title={node.name}
          >
            <span
              class={[
                "file-tree__caret",
                {
                  "file-tree__caret--open": expanded,
                  "file-tree__caret--leaf": !canExpand,
                },
              ]}
              aria-hidden="true"
            >
              <Icon name="down-solid" />
            </span>
            <Icon name={isDirectory ? "folder-arrow" : "notebook-and-pen"} />
            <span class="file-tree__name">{node.name}</span>
            <span class="file-tree__count">
              {isDirectory ? `${children.length} 项` : formatBytes(node.size)}
            </span>
            {props.onPlayFile && isPlayableVideoNode(node, props.platform) && (
              <button
                type="button"
                class="file-tree__play"
                aria-label={`在线播放 ${node.name}`}
                title="在线播放"
                onClick={(e: MouseEvent) => {
                  e.stopPropagation();
                  props.onPlayFile!(node);
                }}
              >
                <span class="file-tree__play-triangle" aria-hidden="true" />
              </button>
            )}
          </div>
          {canExpand && (
            <div class={{ 'file-tree__children-wrap': true, 'file-tree__children-wrap--open': expanded }}>
              <div class="file-tree__children">
                {children.map((child, index) =>
                  renderNode(child, `${key}-${index}`),
                )}
              </div>
            </div>
          )}
        </div>
      );
    };

    return () => (
      <div class="file-tree">{renderNode(props.node, ROOT_KEY)}</div>
    );
  },
});

export default FileTree;
