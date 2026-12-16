<template>
  <div class="doodle-decorations">
    <!-- 胶带（手绘不规则边缘） -->
    <svg
      v-if="tape"
      class="doodle-tape"
      :width="tapeWidth"
      :height="tapeHeight"
      :style="tapeStyle"
      viewBox="0 0 80 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- 胶带主体（不规则边缘） -->
      <path
        d="M3 3 L77 2 L78 4 L77 21 L76 22 L4 23 L2 21 L3 4 Z"
        fill="currentColor"
        fill-opacity="0.65"
        stroke="currentColor"
        stroke-width="0.8"
        stroke-linejoin="round"
      />
      <!-- 胶带纹理（横向条纹） -->
      <line x1="12" y1="3" x2="12" y2="22" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <line x1="24" y1="2" x2="24" y2="23" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <line x1="36" y1="3" x2="36" y2="22" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <line x1="48" y1="2" x2="48" y2="23" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <line x1="60" y1="3" x2="60" y2="22" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <line x1="72" y1="2" x2="72" y2="23" stroke="currentColor" stroke-opacity="0.25" stroke-width="0.6" />
      <!-- 边缘毛边 -->
      <line x1="3" y1="3" x2="5" y2="2" stroke="currentColor" stroke-opacity="0.4" stroke-width="0.5" />
      <line x1="77" y1="2" x2="78" y2="4" stroke="currentColor" stroke-opacity="0.4" stroke-width="0.5" />
      <line x1="2" y1="21" x2="4" y2="23" stroke="currentColor" stroke-opacity="0.4" stroke-width="0.5" />
    </svg>

    <!-- 图钉（手绘风格） -->
    <svg
      v-if="pin"
      class="doodle-pin"
      :width="pinSize"
      :height="pinSize"
      :style="pinStyle"
      viewBox="0 0 32 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- 针头阴影 -->
      <ellipse cx="16" cy="14" rx="9" ry="8" fill="currentColor" fill-opacity="0.15" />
      <!-- 针头主体 -->
      <circle cx="16" cy="12" r="8" fill="currentColor" />
      <!-- 针头内圈 -->
      <circle cx="16" cy="12" r="5.5" fill="currentColor" fill-opacity="0.7" />
      <!-- 高光 -->
      <ellipse cx="13.5" cy="9.5" rx="2.5" ry="2" fill="white" fill-opacity="0.55" transform="rotate(-15 13.5 9.5)" />
      <!-- 针尖（三角形） -->
      <path d="M16 20 L13.5 30 L14.5 34 L16 32 L17.5 34 L18.5 30 Z" fill="currentColor" fill-opacity="0.85" />
      <!-- 针尖高光 -->
      <line x1="16" y1="22" x2="15.5" y2="28" stroke="white" stroke-opacity="0.3" stroke-width="0.8" />
    </svg>

    <!-- 咖啡渍（自然不规则环形） -->
    <svg
      v-if="coffee"
      class="doodle-coffee"
      :width="coffeeSize"
      :height="coffeeSize"
      :style="coffeeStyle"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- 外圈（不规则椭圆） -->
      <ellipse
        cx="32"
        cy="32"
        rx="27"
        ry="25"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-dasharray="7 4 5 3"
        fill="none"
        transform="rotate(5 32 32)"
      />
      <!-- 中圈 -->
      <ellipse
        cx="32"
        cy="32"
        rx="20"
        ry="18"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-dasharray="5 3 4 2"
        fill="none"
        opacity="0.5"
        transform="rotate(-3 32 32)"
      />
      <!-- 内圈 -->
      <ellipse
        cx="32"
        cy="32"
        rx="12"
        ry="11"
        stroke="currentColor"
        stroke-width="0.8"
        stroke-dasharray="3 2"
        fill="none"
        opacity="0.35"
        transform="rotate(8 32 32)"
      />
      <!-- 中心渍点（不规则） -->
      <ellipse
        cx="32"
        cy="32"
        rx="7"
        ry="6.5"
        fill="currentColor"
        fill-opacity="0.12"
        transform="rotate(-5 32 32)"
      />
      <!-- 溅射点（随机分布） -->
      <circle cx="20" cy="18" r="2.2" fill="currentColor" fill-opacity="0.08" />
      <circle cx="42" cy="22" r="1.8" fill="currentColor" fill-opacity="0.06" />
      <circle cx="17" cy="40" r="2" fill="currentColor" fill-opacity="0.09" />
      <circle cx="44" cy="42" r="1.5" fill="currentColor" fill-opacity="0.07" />
      <circle cx="28" cy="14" r="1.2" fill="currentColor" fill-opacity="0.05" />
      <!-- 水渍拖痕 -->
      <path
        d="M25 45 Q28 43, 30 44 Q32 45, 35 43"
        stroke="currentColor"
        stroke-width="0.6"
        stroke-linecap="round"
        fill="none"
        opacity="0.15"
      />
    </svg>

    <!-- 波浪下划线（手绘颤动） -->
    <svg
      v-if="wavy"
      class="doodle-wavy"
      :width="wavyWidth"
      :height="wavyHeight"
      :style="wavyStyle"
      viewBox="0 0 120 14"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M2 8 Q6 2, 12 7 Q18 12, 24 7 Q30 2, 36 8 Q42 13, 48 7 Q54 1, 60 8 Q66 14, 72 7 Q78 0, 84 8 Q90 14, 96 7 Q102 1, 108 8 Q114 13, 118 7"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>

    <!-- 手绘星星（不规则五角） -->
    <svg
      v-if="star"
      class="doodle-star"
      :width="starSize"
      :height="starSize"
      :style="starStyle"
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <!-- 星星主体（手绘不规则） -->
      <path
        d="M14 2 L16.5 9.5 L24 10 L18.5 15 L20 22.5 L14 18.5 L8 22.5 L9.5 15 L4 10 L11.5 9.5 Z"
        fill="currentColor"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-linejoin="round"
      />
      <!-- 中心高光 -->
      <circle cx="14" cy="13" r="2" fill="white" fill-opacity="0.3" />
      <!-- 射线装饰 -->
      <line x1="14" y1="0" x2="14" y2="3" stroke="currentColor" stroke-width="0.8" stroke-linecap="round" opacity="0.5" />
      <line x1="25" y1="6" x2="23" y2="8" stroke="currentColor" stroke-width="0.8" stroke-linecap="round" opacity="0.5" />
      <line x1="3" y1="6" x2="5" y2="8" stroke="currentColor" stroke-width="0.8" stroke-linecap="round" opacity="0.5" />
    </svg>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'

interface Props {
  // 胶带
  tape?: boolean
  tapeWidth?: number
  tapeHeight?: number
  tapeRotate?: number
  tapePosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

  // 图钉
  pin?: boolean
  pinSize?: number
  pinPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

  // 咖啡渍
  coffee?: boolean
  coffeeSize?: number
  coffeePosition?: 'bottom-left' | 'bottom-right'

  // 波浪线
  wavy?: boolean
  wavyWidth?: number
  wavyHeight?: number

  // 星星
  star?: boolean
  starSize?: number
  starPosition?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
}

const props = withDefaults(defineProps<Props>(), {
  tape: false,
  tapeWidth: 80,
  tapeHeight: 24,
  tapeRotate: -3,
  tapePosition: 'top-left',

  pin: false,
  pinSize: 32,
  pinPosition: 'top-right',

  coffee: false,
  coffeeSize: 60,
  coffeePosition: 'bottom-right',

  wavy: false,
  wavyWidth: 100,
  wavyHeight: 12,

  star: false,
  starSize: 24,
  starPosition: 'top-right'
})

const positionStyles: Record<string, Record<string, string>> = {
  'top-left': { top: '0', left: '0' },
  'top-right': { top: '0', right: '0' },
  'bottom-left': { bottom: '0', left: '0' },
  'bottom-right': { bottom: '0', right: '0' }
}

const tapeStyle = computed(() => ({
  ...positionStyles[props.tapePosition],
  transform: `rotate(${props.tapeRotate}deg)`,
  color: 'var(--doodle-marker-yellow)'
}))

const pinStyle = computed(() => ({
  ...positionStyles[props.pinPosition],
  color: 'var(--doodle-marker-red)'
}))

const coffeeStyle = computed(() => ({
  ...positionStyles[props.coffeePosition],
  color: 'var(--doodle-ink)'
}))

const wavyStyle = computed(() => ({
  color: 'var(--doodle-marker-red)'
}))

const starStyle = computed(() => ({
  ...positionStyles[props.starPosition],
  color: 'var(--doodle-marker-yellow)'
}))
</script>
