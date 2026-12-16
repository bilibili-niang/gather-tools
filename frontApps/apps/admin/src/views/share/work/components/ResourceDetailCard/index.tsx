/**
 * ResourceDetailCard - 选中资源明细卡（元信息 + 操作区 + 管理员操作组 + 文件树区）
 *
 * 拆分自 index.tsx（纯移动不改逻辑）：展示子组件。播放/刷新/删除/转存动作 emit 上抛
 * 由页面处理（播放链路/刷新语义/懒加载缓存留在页面编排）；复制提取码与打开链接为
 * 卡片本地行为（原逻辑随迁），文件数 label 与无树原因标注为 props 纯派生（纯函数在 workUtils）。
 * 类名沿用页面 share-work__* 完整前缀（样式来自页面 index.scss，本组件不建 scss）。
 */
import { computed, defineAsyncComponent, defineComponent, ref, type PropType } from "vue";
import { useI18n } from "vue-i18n";
import { Button, Icon, Spin } from "@pkg/ui";
import type { FileTreeNode } from "@pkg/core";
import { PLATFORM_LABELS, platformText } from "@/constants/share";
import { writeClipboard } from "@pkg/utils";
import ContentList, { type ContentWork } from "@/views/share/components/ContentList";
import { formatDateTime, formatBytes } from "@/views/share/detail/utils";
import { formatSeasonCoverage } from "@/views/share/seasons";
import type { ShareItem } from "@/api/share";
import { getTreeEmptyReason, linkStatusLabel, realFileCount } from "../../workUtils";

// 管理员操作组异步加载：仅 admin 渲染，C 端访客不背这份组件图（含 AI 识别/手动匹配/标签编辑等重依赖）
const ShareResourceActions = defineAsyncComponent(() => import("@/components/ShareResourceActions"));

export default defineComponent({
  name: "ResourceDetailCard",
  props: {
    /** 明细卡展示记录（页面 selectedRecord：版本行与管理端详情的合并结果） */
    record: { type: Object as PropType<ShareItem | null>, default: null },
    isAdmin: { type: Boolean, default: false },
    /** 在线播放首候选（树中第一个可播视频，页面播放链路计算后注入） */
    firstPlayable: { type: Object as PropType<FileTreeNode | null>, default: null },
    treeLoading: { type: Boolean, default: false },
    /** 选中资源文件树（页面懒加载结果注入） */
    tree: { type: Object as PropType<any>, default: null },
    works: { type: Array as PropType<ContentWork[]>, default: () => [] },
    treeTruncated: { type: Boolean, default: false },
    /** 存储口径文件数（版本行 fileCount，页面注入保持数据源不变：管理端详情不含该字段） */
    storedFileCount: { type: Number as PropType<number | null>, default: null },
  },
  emits: ["playFile", "playPrefetch", "playFirst", "refresh", "purged", "quarkSave"],
  setup(props, { emit }) {
    const { t } = useI18n();
    // 复制提取码（0924 用户需求）：clipboard API + execCommand 兜底，按钮文案 2s 反馈
    const copied = ref(false);
    let copiedTimer: ReturnType<typeof setTimeout> | undefined;
    const copyExtractCode = async () => {
      const code = props.record?.extractCode;
      if (!code) return;
      copied.value = await writeClipboard(code);
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        copied.value = false;
      }, 2000);
    };

    const openLink = () => {
      const url = props.record?.url;
      if (url) window.open(url, "_blank", "noopener,noreferrer");
    };

    // 文件数 label：有树时递归现算（realFileCount），无树回退版本行存储值
    const fileCountLabel = computed(() => {
      if (props.tree) return String(realFileCount(props.tree));
      return props.storedFileCount != null ? String(props.storedFileCount) : t("sharePublic.card.unknown");
    });

    // 无树原因标注（2026-10-04）：磁力天然无树 / 失效链取不到 / 缺码锁树 / 未探测可补
    const treeEmptyReason = computed(() => getTreeEmptyReason(props.record));

    return () => (
      <section class="share-work__detail-card">
        <div class="share-work__section-heading">
          <span>{t("sharePublic.card.detailTitle")}</span>
        </div>
        <div class="share-work__detail-info">
          <dl class="share-work__detail-meta">
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fTitle")}</dt>
              <dd>{props.record?.title}</dd>
            </div>
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fPlatform")}</dt>
              <dd>{platformText(props.record?.platform ?? "", t)}</dd>
            </div>
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fLinkStatus")}</dt>
              <dd>{linkStatusLabel(props.record?.linkStatus)}</dd>
            </div>
            {(props.record as { coveredSeasons?: number[] } | null)?.coveredSeasons?.length ? (
              <div class="share-work__detail-item">
                <dt>{t("sharePublic.card.fSeasons")}</dt>
                <dd>{formatSeasonCoverage((props.record as unknown as { coveredSeasons?: number[] }).coveredSeasons)}</dd>
              </div>
            ) : null}
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fSize")}</dt>
              <dd>{formatBytes((props.record as { totalSize?: number | null } | null)?.totalSize) ?? t("sharePublic.card.unknown")}</dd>
            </div>
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fFiles")}</dt>
              <dd>{fileCountLabel.value}</dd>
            </div>
            <div class="share-work__detail-item">
              <dt>{t("sharePublic.card.fCreatedAt")}</dt>
              <dd>{formatDateTime(props.record?.createdAt)}</dd>
            </div>
            {props.record?.extractCode ? (
              <div class="share-work__detail-item">
                <dt>{t("sharePublic.card.fExtract")}</dt>
                <dd>{props.record.extractCode}</dd>
              </div>
            ) : null}
          </dl>
          <div class="share-work__detail-actions">
            {props.firstPlayable && props.record?.platform === 'QUARK' && (
              <Button
                type="primary"
                class="share-work__play"
                onMouseenter={() => emit("playPrefetch", props.firstPlayable!)}
                onPointerdown={() => emit("playPrefetch", props.firstPlayable!)}
                onClick={() => emit("playFirst")}
              >
                {t("sharePublic.card.onlinePlay")}
              </Button>
            )}
            {props.record?.extractCode && (
              <Button class="share-work__copy" onClick={copyExtractCode}>
                <Icon name={copied.value ? "ok-bold" : "copy"} />
                {copied.value ? t("sharePublic.card.access.copied") : t("sharePublic.work.copyExtract")}
              </Button>
            )}
            {props.record?.url && (
              <Button type="primary" class="share-work__open" onClick={openLink}>
                <Icon name="link" />
                {t("sharePublic.card.openLink")}
              </Button>
            )}
          </div>
        </div>
        {props.isAdmin && props.record && (
          <div class="share-work__admin-bar">
            <ShareResourceActions
              record={props.record}
              onChanged={() => emit("refresh")}
              enableHardDelete
              onPurged={() => emit("purged")}
              navigateToWorkAfterAiReview
              onQuarkSave={() => emit("quarkSave")}
            />
          </div>
        )}
        <div class="share-work__tree">
          <div class="share-work__section-heading">
            <span>{t("sharePublic.card.fileTree")}</span>
          </div>
          {/* 固定高度容器：加载/空态/树三种状态渲染在同一容器内，切换选中不抖动 */}
          <div class="share-work__tree-scroll">
            {props.treeLoading ? (
              <div class="share-work__tree-loading">
                <Spin />
              </div>
            ) : props.tree ? (
              <ContentList
                tree={props.tree}
                works={props.works}
                truncated={props.treeTruncated}
                platform={props.record?.platform ?? null}
                onPlayFile={(node: { fid: string | null; name: string }) => emit("playFile", node)}
                onPlayPrefetch={(node: { fid: string | null; name: string }) => emit("playPrefetch", node)}
              />
            ) : (
              <div class="share-work__tree-empty">{treeEmptyReason.value}</div>
            )}
          </div>
        </div>
      </section>
    );
  },
});
