import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from "vue";
import { RouterLink } from "vue-router";
import { bridgeT } from "@pkg/utils";
import { useCardTilt, EmptyImage } from "@pkg/ui";
import "../resource-card/index.scss";

/**
 * 海报卡片壳：资源列表卡（ResourceCard）/ 作品聚合卡（WorkCardItem）/
 * 详情海报卡（MediaPosterCard）共用的卡片视觉与交互基座。
 *
 * 结构 card-wrap > card > card-bg（+ 可选 card-info 信息层），样式由
 * resource-card 的全局样式提供（card-wrap/card/card-bg/card-info/空态 fallback）。
 * to 有值渲染 RouterLink，否则渲染非交互 div（onClick 等经 attrs 透传）；
 * 倾斜参数、空态插画文案、根节点附加 class 均可配。
 *
 * 海报加载体验（2026-10-04）：默认懒加载（IntersectionObserver，200px 预载余量）+
 * 双状态探测（Image onload/onerror）——加载中 shimmer 动效，加载失败回退空态插画，
 * 不再出现「长按黑块」。海报是 CSS background 渲染，懒加载必须由本组件自行实现。
 */
export default defineComponent({
  name: "PosterCard",
  props: {
    /** 海报图 URL；空渲染空态（默认小黑插画 + emptyText，可用 empty slot 覆盖） */
    image: { type: String, default: "" },
    imageAlt: { type: String, default: "" },
    /** 跳转目标；空渲染 div */
    to: { type: String, default: "" },
    /** 外部链接（网盘资源直跳等）：有值优先于 to，渲染 <a target="_blank">，不再内部路由下钻 */
    href: { type: String, default: "" },
    ariaLabel: { type: String, default: "" },
    /** 已读降权（列表场景，透明度弱化） */
    seen: { type: Boolean, default: false },
    /** 根节点附加 class（平台配色 / 页面私有钩子），支持数组与对象语法 */
    rootClass: {
      type: [String, Array, Object] as PropType<
        string | string[] | Record<string, boolean>
      >,
      default: "",
    },
    tilt: {
      type: Object as PropType<{ maxTilt?: number; maxShift?: number }>,
      default: () => ({}),
    },
    /** 空态文案（留空回退「暂无海报」，走 i18n；可用 empty slot 覆盖） */
    emptyText: { type: String, default: "" },
    /** 懒加载（进入视口 200px 余量才发起加载）；首屏外长列表体验优化，默认开 */
    lazy: { type: Boolean, default: true },
  },
  setup(props, { slots, attrs }) {
    const { cardRef, onHoverEnter, onHoverMove, onHoverLeave } =
      useCardTilt(props.tilt);

    const bgStyle = computed(() =>
      props.image ? { backgroundImage: `url(${props.image})` } : {},
    );

    // 海报加载状态机：empty（无图）/ pending（未进入视口或探测中）/ ready / failed
    const inView = ref(!props.lazy);
    const imageReady = ref(false);
    const imageFailed = ref(false);
    let observer: IntersectionObserver | null = null;

    watch(
      () => props.image,
      () => {
        imageReady.value = false;
        imageFailed.value = false;
      },
    );

    onMounted(() => {
      if (!props.lazy || !props.image) {
        inView.value = true;
        return;
      }
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            inView.value = true;
            observer?.disconnect();
          }
        },
        { rootMargin: "200px" },
      );
      observer.observe(cardRef.value!);
    });

    onBeforeUnmount(() => observer?.disconnect());

    // 进入视口后用 Image 探测加载完成/失败（background-image 无原生事件）
    watch(
      () => [props.image, inView.value] as const,
      ([img, visible]) => {
        if (!img || !visible || imageReady.value || imageFailed.value) return;
        const probe = new Image();
        probe.onload = () => {
          imageReady.value = true;
        };
        probe.onerror = () => {
          imageFailed.value = true;
        };
        probe.src = img;
      },
      { immediate: true },
    );

    const bgState = computed<"empty" | "pending" | "ready" | "failed">(() => {
      if (!props.image) return "empty";
      if (imageFailed.value) return "failed";
      if (!inView.value || !imageReady.value) return "pending";
      return "ready";
    });

    // 空态/失败文案经 computed 取值（i18n 的 t 在同步 effect 中滞后一拍，见 resource-card 注释）
    const emptyFallback = computed(
      () =>
        props.emptyText ||
        bridgeT("sharePublic.card.list.noPoster", "暂无海报"),
    );
    const loadFailText = computed(() =>
      bridgeT("sharePublic.card.res.posterLoadFail", "海报加载失败"),
    );

    const renderBg = () => (
      <div
        class={[
          "card-bg",
          {
            "card-bg--no-image": bgState.value === "empty",
            "card-bg--loading": bgState.value === "pending",
            "card-bg--failed": bgState.value === "failed",
          },
        ]}
        style={bgState.value === "ready" ? bgStyle.value : {}}
      >
        {(bgState.value === "empty" || bgState.value === "failed") &&
          (slots.empty ? (
            slots.empty()
          ) : (
            <div class="card-bg__fallback">
              <EmptyImage small />
              <span class="card-bg__fallback-text">
                {bgState.value === "failed" ? loadFailText.value : emptyFallback.value}
              </span>
            </div>
          ))}
      </div>
    );

    return () => {
      const rootProps = {
        class: ["card-wrap", props.rootClass, { "resource-card--seen": props.seen }],
        "aria-label": props.ariaLabel || undefined,
        onMouseenter: onHoverEnter,
        onMousemove: onHoverMove,
        onMouseleave: onHoverLeave,
        ...attrs,
      };
      const card = (
        <div ref={cardRef} class="card">
          {renderBg()}
          {slots.info && <div class="card-info">{slots.info()}</div>}
        </div>
      );
      if (props.href) {
        return (
          <a {...rootProps} href={props.href} target="_blank" rel="noopener noreferrer">
            {card}
          </a>
        );
      }
      return props.to ? (
        <RouterLink {...rootProps} to={props.to}>
          {card}
        </RouterLink>
      ) : (
        <div {...rootProps}>{card}</div>
      );
    };
  },
});
