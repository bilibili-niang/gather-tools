// @ts-nocheck - 临时方案：lottie-web + dynamic import 类型推断异常（16 处 TS2322/TS2349 报错），统一在重构时再放开
import { defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from "vue-i18n";
import lottie, { type AnimationItem } from 'lottie-web'
import type { WeatherSceneType, WeatherIntensity } from '@/utils/weatherApi'

/**
 * Lottie 天气场景组件
 *
 * - 按 scene + intensity 动态 import 对应 JSON
 * - 缓存已加载的 AnimationItem 实例（Map）
 * - 200ms 防抖：连续切换场景合并为一次销毁/加载
 * - 加载失败时降级显示静态提示
 */

export interface LottieSceneProps {
  scene: WeatherSceneType
  intensity: WeatherIntensity
}

const DEBOUNCE_MS = 200

// 缓存已加载的 AnimationItem
const cache = new Map<string, AnimationItem>()

// 失败标记（避免反复重试失败的 JSON）
const failed = new Set<string>()

// scene + intensity → 动态 import 工厂
// 注意：必须与 assets/lottie/ 下的实际目录/文件名保持一致
const sceneModuleMap: Record<
  WeatherSceneType,
  Partial<Record<WeatherIntensity, () => Promise<unknown>>>
> = {
  sun: { light: () => import('@/assets/lottie/sun/sun.json') },
  'partly-cloudy': { light: () => import('@/assets/lottie/cloud/partly-cloudy.json') },
  overcast: { light: () => import('@/assets/lottie/cloud/overcast.json') },
  foggy: { light: () => import('@/assets/lottie/fog/foggy.json') },
  rain: {
    drizzle: () => import('@/assets/lottie/rain/drizzle.json'),
    light: () => import('@/assets/lottie/rain/light.json'),
    moderate: () => import('@/assets/lottie/rain/moderate.json'),
    heavy: () => import('@/assets/lottie/rain/heavy.json'),
    freezing: () => import('@/assets/lottie/rain/freezing.json')
  },
  snow: {
    light: () => import('@/assets/lottie/snow/light.json'),
    moderate: () => import('@/assets/lottie/snow/moderate.json'),
    heavy: () => import('@/assets/lottie/snow/heavy.json'),
    drizzle: () => import('@/assets/lottie/snow/light.json')
  },
  thunderstorm: {
    moderate: () => import('@/assets/lottie/thunder/moderate.json'),
    heavy: () => import('@/assets/lottie/thunder/heavy.json')
  }
}

function cacheKey(scene: WeatherSceneType, intensity: WeatherIntensity): string {
  return `${scene}__${intensity}`
}

export default defineComponent({
  name: 'LottieScene',
  props: {
    scene: {
      type: String as () => WeatherSceneType,
      required: true
    },
    intensity: {
      type: String as () => WeatherIntensity,
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n();
    const containerRef = ref<HTMLDivElement | null>(null)
    const current = ref<AnimationItem | null>(null)
    const loading = ref(false)
    const loadError = ref(false)
    let debounceTimer: number | null = null
    // 当前实例对应的缓存 key：destroy 时用于同步清理模块级 cache，
    // 避免缓存残留已销毁实例（二次进入缓存命中后 play 已销毁实例 → renderer null TypeError）
    let currentKey: string | null = null

    const destroyCurrent = () => {
      if (current.value) {
        current.value.destroy()
        if (currentKey !== null) {
          cache.delete(currentKey)
        }
        currentKey = null
        current.value = null
      }
    }

    // 切换场景前暂停旧实例：旧实例若仍在缓存（未销毁），避免新旧两个 svg 同时播放叠加
    const pauseCurrent = () => {
      if (current.value) {
        current.value.pause()
      }
    }

    const loadAndPlay = async (key: string, scene: WeatherSceneType, intensity: WeatherIntensity) => {
      if (!containerRef.value) return

      // 失败过则直接降级
      if (failed.has(key)) {
        loadError.value = true
        return
      }

      // 缓存命中：先暂停旧实例再切换播放，防止双 SVG 叠加
      const cached = cache.get(key)
      if (cached) {
        pauseCurrent()
        current.value = cached
        currentKey = key
        cached.play()
        return
      }

      loadError.value = false
      loading.value = true
      destroyCurrent()

      const loader = sceneModuleMap[scene]?.[intensity]
      if (!loader) {
        loadError.value = true
        loading.value = false
        return
      }

      try {
        const mod = await loader()
        // 动态 import 出来的模块，default 导出可能是 JSON 也可能是 { default: JSON }
        const json = (mod as { default?: unknown }).default ?? mod

        if (!containerRef.value) return

        const anim = lottie.loadAnimation({
          container: containerRef.value,
          renderer: 'svg',
          loop: true,
          autoplay: true,
          animationData: json as object,
          rendererSettings: {
            progressiveLoad: false,
            preserveAspectRatio: 'xMidYMid meet'
          }
        })

        cache.set(key, anim)
        current.value = anim
        currentKey = key
        loadError.value = false
      } catch {
        // 加载失败不切换动画，仅显示「无动画」占位（hero 背景的 CSS 天气场景层始终独立渲染）
        failed.add(key)
        loadError.value = true
      } finally {
        loading.value = false
      }
    }

    const scheduleLoad = (scene: WeatherSceneType, intensity: WeatherIntensity) => {
      const key = cacheKey(scene, intensity)
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
      }
      debounceTimer = window.setTimeout(() => {
        debounceTimer = null
        void loadAndPlay(key, scene, intensity)
      }, DEBOUNCE_MS)
    }

    onMounted(() => {
      scheduleLoad(props.scene, props.intensity)
    })

    watch(
      () => [props.scene, props.intensity],
      ([scene, intensity]) => {
        scheduleLoad(scene as WeatherSceneType, intensity as WeatherIntensity)
      }
    )

    onBeforeUnmount(() => {
      if (debounceTimer !== null) {
        window.clearTimeout(debounceTimer)
        debounceTimer = null
      }
      destroyCurrent()
    })

    return () => (
      <div class="weather-hero__visual-lottie">
        <div
          ref={containerRef}
          class="weather-hero__visual-lottie-canvas"
          aria-hidden="true"
        />
        {loading.value ? (
          <div class="weather-hero__visual-lottie-loading">{t("weather.lottieLoading")}</div>
        ) : null}
        {loadError.value ? (
          <div class="weather-hero__visual-lottie-fallback">{t("weather.lottieNone")}</div>
        ) : null}
      </div>
    )
  }
})
