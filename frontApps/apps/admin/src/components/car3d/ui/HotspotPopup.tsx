/**
 * 热点信息弹窗组件
 */

import { defineComponent, type VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCarStore, useInteractionStore } from '@/store/car3d'
import { carText } from '@/components/car3d/carText'
import './HotspotPopup.scss'

// SVG 图标映射（Vue JSX 全局无 JSX namespace，返回节点类型用 Vue 本体的 VNode）
const iconSvgs: Record<string, () => VNode> = {
  Light: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
    </svg>
  ),
  WindPower: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M9.59 4.59A2 2 0 1 1 11 8H2m10.59 11.41A2 2 0 1 0 14 16H2m15.73-8.27A2.5 2.5 0 1 1 19.5 12H2" />
    </svg>
  ),
  Door: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M13 4h3a2 2 0 0 1 2 2v14M2 4h3M2 4v16M2 4h3M13 4v16" />
    </svg>
  ),
  Radar: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19.07 4.93l-1.41 1.41M12 2a10 10 0 0 1 10 10M12 6a6 6 0 0 1 6 6M12 10a2 2 0 0 1 2 2" />
      <circle cx="12" cy="18" r="2" />
    </svg>
  ),
  TrendCharts: () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 3v18h18M18 9l-5 5-4-4-3 3" />
    </svg>
  )
}

const DefaultIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="10" />
    <path d="M12 16v-4M12 8h.01" />
  </svg>
)

export default defineComponent({
  name: 'HotspotPopup',
  setup() {
    const carStore = useCarStore()
    const interactionStore = useInteractionStore()
    const { t } = useI18n()

    const getActiveHotspot = () => {
      if (!interactionStore.hotspotState.activeHotspotId || !carStore.currentCar) return null
      return carStore.currentCarHotspots.find(
        (h) => h.id === interactionStore.hotspotState.activeHotspotId
      )
    }

    const handleClose = () => {
      interactionStore.deactivateHotspot()
    }

    const getCategoryLabel = (category: string) => {
      const key = 'car3d.ui.hotspot.category.' + category
      const translated = t(key)
      return translated === key ? category : translated
    }

    const getCategoryColor = (category: string) => {
      const colors: Record<string, string> = {
        exterior: 'rgba(255, 255, 255, 0.85)',
        power: 'rgba(255, 120, 100, 0.85)',
        safety: 'rgba(120, 200, 140, 0.85)',
        tech: 'rgba(220, 200, 120, 0.85)'
      }
      return colors[category] || 'rgba(255, 255, 255, 0.85)'
    }

    return () => {
      const hotspot = getActiveHotspot()
      if (!hotspot) return null

      const IconComponent = iconSvgs[hotspot.icon] || DefaultIcon

      return (
        <div class="hotspot-popup">
          <div class="hotspot-popup__header">
            <div
              class="hotspot-popup__category"
              style={{ '--category-bg': getCategoryColor(hotspot.category) }}
            >
              {getCategoryLabel(hotspot.category)}
            </div>
            <button class="hotspot-popup__close" onClick={handleClose}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div class="hotspot-popup__content">
            <div class="hotspot-popup__icon">
              <IconComponent />
            </div>
            <div class="hotspot-popup__info">
              <div class="hotspot-popup__title">{carText(hotspot as unknown as Record<string, unknown>, 'title', t)}</div>
              <div class="hotspot-popup__description">{carText(hotspot as unknown as Record<string, unknown>, 'description', t)}</div>
            </div>
          </div>
        </div>
      )
    }
  }
})
