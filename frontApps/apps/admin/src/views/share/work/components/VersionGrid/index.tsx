/**
 * VersionGrid - 「全部版本」选中式版本卡网格（选中态 / 下架徽章 / 季覆盖 chip）
 *
 * 拆分自 index.tsx（纯移动不改逻辑）：展示子组件。点击选中 emit("select")、
 * 按下预取 emit("prefetch") 上抛由页面处理（预取 Promise 缓存与竞态序号留在页面编排）。
 * 类名沿用页面 share-work__* 完整前缀（样式来自页面 index.scss，本组件不建 scss）。
 */
import { defineComponent, type PropType } from "vue";
import { ResourceCard } from "@pkg/core";
import { SHARE_STATUS } from "@/constants/share";
import { platformIconFor } from "@/constants/platformIcons";
import { formatSeasonCoverage } from "@/views/share/seasons";
import type { ItemVersion, ItemVersionAdmin, WorkVersion } from "@/api/share";
import { useI18n } from "vue-i18n";

/** 版本行类型（双口径并集：works 接口 / item 化公开与管理端口径） */
export type WorkVersionRow = WorkVersion | ItemVersion | ItemVersionAdmin;

export default defineComponent({
  name: "VersionGrid",
  props: {
    versions: { type: Array as PropType<WorkVersionRow[]>, required: true },
    /** 当前选中版本的 id（页面已按 selectedVersion 解析：未命中回退首版本） */
    selectedId: { type: String, required: true },
    /** 已读资源判断（页面 useSeenResources 注入，保持同一响应式来源） */
    isSeen: { type: Function as PropType<(id: string) => boolean>, required: true },
  },
  emits: ["select", "prefetch"],
  setup(props, { emit }) {
    const { t } = useI18n();
    return () => (
      <section class="share-work__versions-card">
        <div class="share-work__section-heading">
          <span>{t("sharePublic.card.version.allVersions")}</span>
          <span class="share-work__section-tip">{t("sharePublic.card.version.tip")}</span>
        </div>
        <div class="share-work__grid">
          {props.versions.map((v) => {
            const platformIcon = platformIconFor(v.platform);
            return (
            <div
              key={v.id}
              class={[
                "share-work__cell",
                {
                  "share-work__cell--selected": v.id === props.selectedId,
                  "share-work__cell--offline":
                    Number((v as { status?: number }).status) === SHARE_STATUS.OFFLINE,
                },
              ]}
              role="button"
              tabindex={0}
              onPointerdown={() => emit("prefetch", v.id)}
              onClick={() => emit("select", v.id)}
              onKeydown={(e: KeyboardEvent) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  emit("select", v.id);
                }
              }}
            >
              {/* 0924 选中式：卡不再跳转/外跳，点击仅选中，明细与文件树在下方展示 */}
              <ResourceCard
                item={v}
                seen={props.isSeen(v.id)}
                actionIcon={platformIcon}
              />
              {/* 管理端口径（0925）：下架版本在组内可见可管理，左上角状态徽章 */}
              {Number((v as { status?: number }).status) === SHARE_STATUS.OFFLINE && (
                <span class="share-work__cell-offline">{t("sharePublic.card.version.offline")}</span>
              )}
              {/* 多季合集资源覆盖标识 */}
              {formatSeasonCoverage((v as { coveredSeasons?: number[] }).coveredSeasons) && (
                <span class="share-work__seasons">
                  {formatSeasonCoverage((v as { coveredSeasons?: number[] }).coveredSeasons)}
                </span>
              )}
            </div>
            );
          })}
        </div>
      </section>
    );
  },
});
