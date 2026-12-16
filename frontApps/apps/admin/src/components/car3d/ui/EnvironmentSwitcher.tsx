/**
 * 环境切换器组件
 */

import { defineComponent, type VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSceneStore } from '@/store/car3d'
import type { EnvironmentType } from '@/types/car3d'
import './EnvironmentSwitcher.scss'

// SVG 图标
const ShowroomIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" />
  </svg>
)

const CityDayIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
)

const CityDuskIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 10V2m0 18v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2m16 0h2" />
    <path d="M17 17h.01M7 17h.01" />
    <path d="M12 6a6 6 0 0 0-6 6h12a6 6 0 0 0-6-6z" />
  </svg>
)

const NightIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
  </svg>
)

const TrackIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="10" />
    <path d="M12 6v6l4 2" />
  </svg>
)

const RainIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M16 13V2M8 13V2M12 15V4M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25" />
    <path d="M8 19v2M8 14v2M16 19v2M16 14v2" />
  </svg>
)

const SnowIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M20 17.58A5 5 0 0 0 18 8h-1.26A8 8 0 1 0 4 16.25" />
    <path d="M8 16h.01M8 20h.01M12 18h.01M12 22h.01M16 16h.01M16 20h.01" />
  </svg>
)

// Vue JSX 全局无 JSX namespace，返回节点类型用 Vue 本体的 VNode
const iconMap: Record<EnvironmentType, () => VNode> = {
  showroom: ShowroomIcon,
  'city-day': CityDayIcon,
  'city-dusk': CityDuskIcon,
  night: NightIcon,
  track: TrackIcon,
  rain: RainIcon,
  snow: SnowIcon
}

export default defineComponent({
  name: 'EnvironmentSwitcher',
  setup() {
    const sceneStore = useSceneStore()
    const { t } = useI18n()

    const environments: { type: EnvironmentType; labelKey: string }[] = [
      { type: 'showroom', labelKey: 'car3d.ui.environment.showroom' },
      { type: 'city-day', labelKey: 'car3d.ui.environment.cityDay' },
      { type: 'city-dusk', labelKey: 'car3d.ui.environment.cityDusk' },
      { type: 'night', labelKey: 'car3d.ui.environment.night' },
      { type: 'track', labelKey: 'car3d.ui.environment.track' },
      { type: 'rain', labelKey: 'car3d.ui.environment.rain' },
      { type: 'snow', labelKey: 'car3d.ui.environment.snow' }
    ]

    const switchEnvironment = (envType: EnvironmentType) => {
      sceneStore.setEnvironment(envType)
    }

    return () => (
      <div class="environment-switcher">
        <div class="environment-switcher__list">
          {environments.map((env) => {
            const IconComponent = iconMap[env.type]
            return (
              <button
                key={env.type}
                class={[
                  'environment-switcher__item',
                  { 'environment-switcher__item--active': sceneStore.environment === env.type }
                ]}
                onClick={() => switchEnvironment(env.type)}
                title={t(env.labelKey)}
              >
                <span class="environment-switcher__item-icon">
                  <IconComponent />
                </span>
                <span class="environment-switcher__item-label">{t(env.labelKey)}</span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }
})
