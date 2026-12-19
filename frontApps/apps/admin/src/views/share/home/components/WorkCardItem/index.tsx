import { computed, defineComponent, type PropType } from "vue";
import { useRouter } from "vue-router";
import { useContextMenu, PosterCard } from "@pkg/core";
import { PLATFORM_LABELS } from "@pkg/config";
import { tmdbImageUrl } from "@pkg/utils";
import { formatBytes } from "../../../detail/utils";
import type { ShareItemCard } from "@/api/share";
import { FALLBACK_PLATFORM_ICON, PLATFORM_ICONS } from "@/constants/platformIcons";
import "./index.scss";
import { useI18n } from "vue-i18n";

// 影片聚合卡（0924 首页聚合粒度=影片）：PosterCard 壳 + 影片信息层，
// 点击进影片详情页（包含该影片的全部网盘资源）；旧数据防御链：组键 → 条目 id → 资源详情
export default defineComponent({
  name: "WorkCardItem",
  props: {
    work: { type: Object as PropType<ShareItemCard>, required: true },
    /** 管理员可重匹配 TMDB：由页面按 share:manage 权限注入 */
    canRematch: { type: Boolean, default: false },
    onRematch: { type: Function as PropType<(work: ShareItemCard) => void>, default: undefined },
  },
  setup(props) {
    const { t } = useI18n();
    const router = useRouter();

    // ---- 派生：TMDB 海报 URL ----
    const posterUrl = computed(() =>
      // tmdbImageUrl 标注返回 string | null，入参非空时恒返回串；?? "" 收窄为 PosterCard image 的 string 形
      (props.work.posterPath ? tmdbImageUrl(props.work.posterPath) : "") ?? "",
    );

    // ---- 交互：进入影片详情（workId 优先，历史卡兜底资源详情）----
    const open = () => {
      // 作品身份 workId（share_work.id，不可变）为详情页唯一标识（2026-12-10），
      // 不再用派生的 groupKey（重匹配 t:→e: 会漂移）。缺 workId 的历史卡兜底资源详情。
      if (props.work.workId) void router.push(`/share/work/${props.work.workId}`);
      else void router.push(`/share/detail/${props.work.id}`);
    };

    // ---- 交互：重匹配右键菜单（桌面右键 / 触屏长按 / 键盘 Shift+F10 共用入口）----
    // 重匹配菜单：桌面右键 / 触屏长按（浏览器映射为 contextmenu）/ 键盘 Shift+F10 三条路径共用。
    // 菜单是唯一入口——不再在 hover 层塞重复按钮；权限在入口守卫，无权限时连 preventDefault 都不做，
    // 保留浏览器原生菜单。useContextMenu 内部按 pageX/pageY 定位，键盘路径用卡片下沿坐标。
    const showRematchMenu = (x: number, y: number, source?: MouseEvent) => {
      if (!props.canRematch || !props.onRematch) return;
      useContextMenu(
        {
          pageX: x,
          pageY: y,
          stopPropagation: () => source?.stopPropagation(),
          preventDefault: () => source?.preventDefault(),
        } as MouseEvent,
        {
          list: [
            {
              key: "rematch-tmdb",
              title: t("shareAdmin.actions.rematchTmdb"),
              iconfont: "link",
              handler: () => props.onRematch?.(props.work),
            },
          ],
        },
      );
    };

    return () => (
      <PosterCard
        rootClass="work-card-item"
        image={posterUrl.value}
        ariaLabel={t("sharePublic.card.work.workAria", { title: props.work.displayTitle || props.work.title, n: props.work.versionCount })}
        role="link"
        tabindex={0}
        onClick={open}
        onContextmenu={(e: MouseEvent) => showRematchMenu(e.pageX, e.pageY, e)}
        onKeydown={(e: KeyboardEvent) => {
          // 菜单是鼠标/触屏专属入口，键盘补 Shift+F10 与 ContextMenu 键，避免删掉按钮后键盘用户丢失入口
          if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
            showRematchMenu(rect.left + window.scrollX, rect.bottom + window.scrollY);
            return;
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            open();
          }
        }}
      >
        {{
          info: () => (
            <>
              <div class="card-info-head">
                <span class="resource-card__tag resource-card__status resource-card__status--valid">
                  {t("sharePublic.card.work.versionN", { n: props.work.versionCount })}
                </span>
                <span class="resource-card__tag resource-card__platform card-info-platform">
                  {props.work.seasonNumber > 0 ? t("sharePublic.card.work.seasonN", { n: props.work.seasonNumber }) : props.work.year ? t("sharePublic.card.work.yearN", { y: props.work.year }) : t("sharePublic.card.work.workTag")}
                </span>
              </div>
              <h3 class="card-info-title">{props.work.displayTitle || props.work.title}</h3>
              {/* 0922 T2.2：评分与大小常显（hover 不再是唯一获知途径）；年份/版本数已在海报角标 */}
              <div class="card-info-meta-line">
                <span>
                  {props.work.rating ? t("sharePublic.card.work.scoreN", { v: Number(props.work.rating).toFixed(1) }) : t("sharePublic.card.work.noScore")}
                </span>
                {props.work.totalSize != null && <span>{formatBytes(props.work.totalSize)}</span>}
              </div>
              <div class="card-info-secondary">
                <div class="card-info-meta">
                  <span>{t("sharePublic.card.work.viewN", { n: props.work.viewCount })}</span>
                </div>
              <div class="card-info-footer">
                {/* 2026-10-24 用户需求：hover 层「查看全部版本」文字 → 该作品收录的网盘平台 icon 组 */}
                  <span class="card-info-platform-icons">
                    {props.work.platforms.map((p) => {
                      const label = PLATFORM_LABELS[p] ?? p;
                      return (
                        <img
                          key={p}
                          class="card-info-platform-icon"
                          src={PLATFORM_ICONS[p] ?? FALLBACK_PLATFORM_ICON}
                          alt={label}
                          title={label}
                        />
                      );
                    })}
                  </span>
                </div>
              </div>
            </>
          ),
        }}
      </PosterCard>
    );
  },
});
