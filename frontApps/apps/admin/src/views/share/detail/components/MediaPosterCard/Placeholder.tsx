/**
 * 海报空态占位：小黑 IP 海报形插画（2:3 竖版）
 * 小黑举着一块空白海报"此处无图"，随主题变量自适应
 */
import { defineComponent } from "vue";

export default defineComponent({
  name: "IcePosterPlaceholder",
  setup() {
    return () => (
      <svg class="ice-poster-placeholder" viewBox="0 0 120 180" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {/* 海报框 */}
        <rect
          class="ice-poster-placeholder-frame"
          x="14"
          y="8"
          width="92"
          height="148"
          rx="6"
        />
        {/* 海报内空虚线 */}
        <path
          class="ice-poster-placeholder-dash"
          d="M30 40 L90 40 M30 52 L74 52"
          stroke-dasharray="4 5"
        />
        {/* 小黑：举着海报下沿，只露出上半身 */}
        <path
          class="ice-poster-placeholder-body"
          d="M50 132 Q48 116 56 110 Q64 104 72 110 Q79 116 77 132 Q76 140 74 146 L54 146 Q51 140 50 132 Z"
        />
        {/* 白点眼 */}
        <circle class="ice-poster-placeholder-eye" cx="60" cy="120" r="2.2" />
        <circle class="ice-poster-placeholder-eye" cx="68" cy="119" r="2.2" />
        {/* 细胳膊：双手扒着海报下沿 */}
        <path class="ice-poster-placeholder-limb" d="M52 122 L44 118" />
        <path class="ice-poster-placeholder-limb" d="M76 122 L84 118" />
        {/* 地面短线 */}
        <path class="ice-poster-placeholder-ground" d="M26 164 L34 164" />
        <path class="ice-poster-placeholder-ground" d="M86 164 L96 164" />
      </svg>
    );
  },
});
