/**
 * 视角选择器组件
 */

import { defineComponent, type VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSceneStore } from '@/store/car3d'
import type { CameraViewType } from '@/types/car3d'
import './ViewSelector.scss'

// SVG 图标
const DefaultIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
    <path d="M12 8v4l2 2" />
  </svg>
)

const DriverIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
)

const EngineIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
  </svg>
)

const ChassisIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2" y="8" width="20" height="8" rx="2" />
    <circle cx="6" cy="18" r="2" />
    <circle cx="18" cy="18" r="2" />
    <path d="M6 8V6a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
  </svg>
)

const ExplodedIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 2l3 7h7l-5.5 4.5 2 7L12 16l-6.5 4.5 2-7L2 9h7z" />
  </svg>
)

const DrivingIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5 17h14M5 17a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1l2-3h8l2 3h1a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2M5 17l-1 4h16l-1-4" />
    <circle cx="7.5" cy="14.5" r="1.5" />
    <circle cx="16.5" cy="14.5" r="1.5" />
  </svg>
)

// Vue JSX 全局无 JSX namespace，返回节点类型用 Vue 本体的 VNode
const iconMap: Record<CameraViewType, () => VNode> = {
  default: DefaultIcon,
  driver: DriverIcon,
  engine: EngineIcon,
  undercarriage: ChassisIcon,
  exploded: ExplodedIcon,
  driving: DrivingIcon
}

export default defineComponent({
  name: 'ViewSelector',
  setup() {
    const sceneStore = useSceneStore()
    const { t } = useI18n()

    const views: { type: CameraViewType; labelKey: string }[] = [
      { type: 'default', labelKey: 'car3d.ui.view.default' },
      { type: 'driver', labelKey: 'car3d.ui.view.driver' },
      { type: 'engine', labelKey: 'car3d.ui.view.engine' },
      { type: 'undercarriage', labelKey: 'car3d.ui.view.undercarriage' },
      { type: 'exploded', labelKey: 'car3d.ui.view.exploded' },
      { type: 'driving', labelKey: 'car3d.ui.view.driving' }
    ]

    const switchView = (viewType: CameraViewType) => {
      sceneStore.setCameraView(viewType)
    }

    return () => (
      <div class="view-selector">
        <div class="view-selector__list">
          {views.map((view) => {
            const IconComponent = iconMap[view.type]
            return (
              <button
                key={view.type}
                class={[
                  'view-selector__item',
                  { 'view-selector__item--active': sceneStore.cameraView === view.type }
                ]}
                onClick={() => switchView(view.type)}
                title={t(view.labelKey)}
              >
                <span class="view-selector__item-icon">
                  <IconComponent />
                </span>
                <span class="view-selector__item-label">{t(view.labelKey)}</span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }
})
