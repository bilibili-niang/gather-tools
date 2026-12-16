/**
 * 导航栏组件
 */

import { defineComponent } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useCarStore, useSceneStore } from '@/store/car3d'
import { carText } from '@/components/car3d/carText'
import './NavBar.scss'

export default defineComponent({
  name: 'NavBar',
  setup() {
    const router = useRouter()
    const carStore = useCarStore()
    const sceneStore = useSceneStore()
    const { t } = useI18n()

    // 返回首页
    const goBack = () => {
      router.push('/landing')
    }

    // 切换全屏
    const toggleFullscreen = () => {
      sceneStore.toggleFullscreen()
      if (document.fullscreenElement) {
        document.exitFullscreen()
      } else {
        document.documentElement.requestFullscreen()
      }
    }

    return () => (
      <div class="car3d-nav">
        <div class="car3d-nav__left">
          <button class="car3d-nav__back" onClick={goBack}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
            <span class="car3d-nav__back-text">{t('car3d.ui.nav.back')}</span>
          </button>

          {carStore.currentCar && (
            <div class="car3d-nav__car-info">
              <div class="car3d-nav__car-name">{carText(carStore.currentCar as unknown as Record<string, unknown>, 'name', t)}</div>
              <div class="car3d-nav__car-brand">{carText(carStore.currentCar as unknown as Record<string, unknown>, 'brand', t)}</div>
            </div>
          )}
        </div>

        <div class="car3d-nav__center">
          <div class="car3d-nav__logo">{t('car3d.ui.brand')}</div>
        </div>

        <div class="car3d-nav__right">
          <button class="car3d-nav__action" onClick={toggleFullscreen} title={t('car3d.ui.shortcut.fullscreen')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
            </svg>
          </button>
        </div>
      </div>
    )
  }
})
