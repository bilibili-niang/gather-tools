import { ref, type Ref } from "vue";

interface CardTiltOptions {
  /** 最大倾斜角度（deg） */
  maxTilt?: number;
  /** 最大视差位移（px） */
  maxShift?: number;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 卡片 3D 倾斜 + 背景视差 hover 交互（ResourceCard 同款）。
 *
 * cardRef 绑定被变换的元素（应用 --ry/--rx 倾斜）；三个 handler 绑定
 * hover 感应区域——通常与 cardRef 同一元素，也可绑在外层容器上。
 * CSS 侧约定：目标元素 transform 使用 var(--ry)/var(--rx)，
 * 视差层使用 var(--bgx)/var(--bgy)，回弹过渡挂在 .is-returning 类上。
 */
export function useCardTilt(options: CardTiltOptions = {}) {
  const maxTilt = options.maxTilt ?? 10;
  const maxShift = options.maxShift ?? 16;

  const cardRef: Ref<HTMLElement | null> = ref(null);
  let rectCache: Rect | null = null;

  const applyTransform = (style: CSSStyleDeclaration, px: number, py: number) => {
    style.setProperty("--ry", `${px * maxTilt}deg`);
    style.setProperty("--rx", `${py * -maxTilt}deg`);
    style.setProperty("--bgx", `${px * -maxShift}px`);
    style.setProperty("--bgy", `${py * -maxShift}px`);
    // 方向性投影：阴影偏向鼠标反方向，增强"被拿起"的立体感（CSS 侧可选使用）
    style.setProperty("--sdx", `${px * -maxShift * 1.2}px`);
    style.setProperty("--sdy", `${py * -maxShift * 1.2}px`);
  };

  const normalize = (value: number) => Math.max(-1, Math.min(1, value));

  const onHoverEnter = (event: MouseEvent) => {
    if (!cardRef.value) return;
    // rect 在进入时缓存一次，mousemove 内零布局读取
    rectCache = cardRef.value.getBoundingClientRect();
    cardRef.value.classList.remove("is-returning");
    // 立即以进入点更新一次，避免从旧位置跳变
    applyTransformFromEvent(event);
  };

  const onHoverMove = (event: MouseEvent) => {
    if (!cardRef.value || !rectCache) return;
    applyTransformFromEvent(event);
  };

  const onHoverLeave = () => {
    rectCache = null;
    if (!cardRef.value) return;
    const card = cardRef.value;
    card.classList.add("is-returning");
    card.style.setProperty("--ry", "0deg");
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--bgx", "0px");
    card.style.setProperty("--bgy", "0px");
    card.style.setProperty("--sdx", "0px");
    card.style.setProperty("--sdy", "0px");
    const cleanup = (e: TransitionEvent) => {
      if (e.propertyName !== "transform") return;
      card.classList.remove("is-returning");
      card.removeEventListener("transitionend", cleanup);
    };
    card.addEventListener("transitionend", cleanup);
  };

  const applyTransformFromEvent = (event: MouseEvent) => {
    if (!cardRef.value || !rectCache) return;
    const px =
      (event.clientX - rectCache.left - rectCache.width / 2) /
      (rectCache.width / 2);
    const py =
      (event.clientY - rectCache.top - rectCache.height / 2) /
      (rectCache.height / 2);
    applyTransform(cardRef.value.style, normalize(px), normalize(py));
  };

  return { cardRef, onHoverEnter, onHoverMove, onHoverLeave };
}
