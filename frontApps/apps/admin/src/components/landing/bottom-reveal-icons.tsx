import { defineComponent } from 'vue'

/**
 * 落地页底部 CTA 的三个小黑 icon（ian-xiaohei-illustrations 技能 IP 规范的手绘 SVG 版）：
 * 黑色实心身体 + 白点眼 + 细胳膊，小黑必须参与核心动作。
 * 颜色全部走主题变量：身体随 --ice-empty-figure 深浅色自适应，点缀用板报 --board-accent。
 * 构图保持大而简：48 viewBox 在 44px 内渲染，元素数量压到最少。
 */

const bodyFill = 'var(--ice-empty-figure, var(--color-text-base))'
const eyeFill = 'var(--ice-color-bg-100)'
const accent = 'var(--board-accent, var(--ice-color-primary))'

/** 持续更新：小黑头顶的收录循环箭头（新资源每日转入） */
export const IconRefresh = defineComponent({
  name: 'XiaoheiIconRefresh',
  setup() {
    return () => (
      <svg class="xh-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {/* 头顶循环箭头 */}
        <path class="xh-icon__accent" d="M15 13 Q24 4 33 12" />
        <path class="xh-icon__accent" d="M33 12 L33.5 6.5 M33 12 L27.5 11.5" />
        {/* 小黑：黑色实心身体（轮廓微歪手绘感） */}
        <path
          class="xh-icon__body"
          d="M15.5 42 Q14 25 24 23 Q34 25 32.5 42 Z"
        />
        {/* 白点眼 */}
        <circle class="xh-icon__eye" cx="20.5" cy="31.5" r="2.2" />
        <circle class="xh-icon__eye" cx="27.5" cy="31.5" r="2.2" />
        {/* 细胳膊上举指箭头 + 细腿 */}
        <path class="xh-icon__limb" d="M31 27 Q35 23 34 16" />
        <path class="xh-icon__limb" d="M20 42 L20 46" />
        <path class="xh-icon__limb" d="M28 42 L28 46" />
      </svg>
    )
  }
})

/** 多平台覆盖：小黑踩在大平台上，双手各托一块小平台 */
export const IconPlatforms = defineComponent({
  name: 'XiaoheiIconPlatforms',
  setup() {
    return () => (
      <svg class="xh-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {/* 小黑踩在大平台上 */}
        <path
          class="xh-icon__body"
          d="M15.5 38 Q14.5 19 24 17.5 Q33.5 19 32.5 38 Z"
        />
        <circle class="xh-icon__eye" cx="20.6" cy="27" r="2.2" />
        <circle class="xh-icon__eye" cx="27.4" cy="27" r="2.2" />
        {/* 双臂平举托着左右两块小平台 */}
        <path class="xh-icon__limb" d="M15.5 26 L9 24.5" />
        <path class="xh-icon__limb" d="M32.5 26 L39 24.5" />
        <rect class="xh-icon__accent" x="2" y="20" width="7" height="5" rx="1.5" />
        <rect class="xh-icon__accent" x="39" y="20" width="7" height="5" rx="1.5" />
        {/* 大平台 */}
        <rect class="xh-icon__accent xh-icon__accent--fill" x="7" y="40" width="34" height="6" rx="2" />
      </svg>
    )
  }
})

/** 失效检测：小黑举放大镜检查一根断开的链接 */
export const IconDetect = defineComponent({
  name: 'XiaoheiIconDetect',
  setup() {
    return () => (
      <svg class="xh-icon" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        {/* 大放大镜：镜内一节断开的链接 */}
        <circle class="xh-icon__accent" cx="17" cy="18" r="11" />
        <path class="xh-icon__limb" d="M11.5 21 L16.5 15.5" />
        <path class="xh-icon__limb" d="M19.5 13.5 L22.5 16.5" />
        {/* 镜柄由小黑握着 */}
        <path class="xh-icon__limb" d="M25 27 L32 36" />
        {/* 小黑 */}
        <path
          class="xh-icon__body"
          d="M29.5 42 Q28.5 29 35 27.5 Q41.5 29 40 42 Z"
        />
        <circle class="xh-icon__eye" cx="33.4" cy="33.5" r="2.2" />
        <circle class="xh-icon__eye" cx="39.2" cy="33.5" r="2.2" />
        <path class="xh-icon__limb" d="M36 41 L36 45.5" />
      </svg>
    )
  }
})
