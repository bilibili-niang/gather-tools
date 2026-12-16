/**
 * 3D汽车展示页面
 */

import { defineComponent, ref, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCarStore, useSceneStore, useInteractionStore, useUiStore } from '@/store/car3d'
import {
  ThreeCanvas,
  CarModel,
  EnvironmentMap,
  ParticleSystem,
  HotspotMarker
} from '@/components/car3d/three'
import {
  NavBar,
  ControlPanel,
  ColorPicker,
  SpecCard,
  EnvironmentSwitcher,
  ViewSelector,
  HotspotPopup,
  LoadingScreen
} from '@/components/car3d/ui'
import './index.scss'

export default defineComponent({
  name: 'Car3DView',
  setup() {
    const carStore = useCarStore()
    const sceneStore = useSceneStore()
    const interactionStore = useInteractionStore()
    const uiStore = useUiStore()
    const { t } = useI18n()

    // 面板自动淡出：3秒无操作后面板降低透明度
    const isIdle = ref(false)
    let idleTimer: ReturnType<typeof setTimeout> | null = null

    const resetIdleTimer = () => {
      isIdle.value = false
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        isIdle.value = true
      }, 3000)
    }

    // 初始化
    onMounted(async () => {
      sceneStore.resetLoading()
      await carStore.init()
      sceneStore.finishLoading()
      setTimeout(() => {
        uiStore.setShowLoading(false)
      }, 500)
    })

    // 键盘快捷键
    const handleKeydown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'Escape':
          uiStore.closeMobileDrawer()
          interactionStore.deactivateHotspot()
          break
        case 'f':
        case 'F':
          sceneStore.toggleFullscreen()
          break
        case 'r':
        case 'R':
          sceneStore.toggleAutoRotate()
          break
      }
    }

    onMounted(() => {
      window.addEventListener('keydown', handleKeydown)
      window.addEventListener('mousemove', resetIdleTimer)
      window.addEventListener('mousedown', resetIdleTimer)
      resetIdleTimer()
    })

    onBeforeUnmount(() => {
      window.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('mousemove', resetIdleTimer)
      window.removeEventListener('mousedown', resetIdleTimer)
      if (idleTimer) clearTimeout(idleTimer)
    })

    return () => (
      <div class={['car3d-view', { 'car3d-view--idle': isIdle.value }]}>
        {/* 加载页面 */}
        {uiStore.showLoading && <LoadingScreen />}

        {/* 导航栏 */}
        {uiStore.showNavBar && <NavBar />}

        {/* 3D画布 */}
        <div class="car3d-view__canvas">
          <ThreeCanvas>
            <CarModel />
            <EnvironmentMap />
            <ParticleSystem />
            <HotspotMarker />
          </ThreeCanvas>
        </div>

        {/* 环境切换器 */}
        <EnvironmentSwitcher />

        {/* 视角选择器 */}
        <ViewSelector />

        {/* 配色选择器 */}
        <ColorPicker />

        {/* 参数面板 */}
        {uiStore.isSpecPanelOpen && <SpecCard />}

        {/* 底部控制面板 */}
        {uiStore.showControlPanel && <ControlPanel />}

        {/* 热点弹窗 */}
        {interactionStore.hotspotState.activeHotspotId && <HotspotPopup />}

        {/* 右下角快捷按钮 */}
        <div class="car3d-view__shortcuts">
          <button
            class="car3d-view__shortcut"
            onClick={sceneStore.toggleAutoRotate}
            title={t('car3d.ui.shortcut.autoRotate')}
          >
            {sceneStore.isAutoRotate ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <rect x="6" y="4" width="4" height="16" />
                <rect x="14" y="4" width="4" height="16" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
            )}
          </button>
          <button
            class="car3d-view__shortcut"
            onClick={uiStore.toggleSpecPanel}
            title={t('car3d.ui.spec.title')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" />
            </svg>
          </button>
          <button
            class="car3d-view__shortcut"
            onClick={sceneStore.toggleFullscreen}
            title={t('car3d.ui.shortcut.fullscreen')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
          </button>
        </div>

        {/* 车型切换 */}
        {carStore.carList.length > 1 && (
          <div class="car3d-view__car-list">
            {carStore.carList.map((car) => (
              <button
                key={car.id}
                class={[
                  'car3d-view__car-item',
                  { 'car3d-view__car-item--active': carStore.currentCar?.id === car.id }
                ]}
                onClick={() => carStore.selectCar(car.id)}
              >
                <span class="car3d-view__car-name">{car.name}</span>
                <span class="car3d-view__car-price">
                  {t('car3d.ui.car.priceFrom', {
                    price: (car.basePrice / 10000).toFixed(1),
                    priceK: Math.round(car.basePrice / 1000)
                  })}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    )
  }
})

/** 路由元信息 */
export const routeMeta = {
  title: '3D汽车展示',
  // 1：欢迎页固定 order 0 占第一位，此处让位（仅 dev 显示，hideInProd）
  order: 1,
  hideInMenu: false,
  hideInProd: true,
  purePage: true,
  icon: 'box',
  requiresAuth: false
}
