/**
 * 3D画布容器组件
 */

import { defineComponent, ref, onMounted, onBeforeUnmount, provide } from 'vue'
import { useI18n } from 'vue-i18n'
import { useThreeScene } from '@/composables/car3d'
import { useSceneStore } from '@/store/car3d'
import './ThreeCanvas.scss'

export default defineComponent({
  name: 'ThreeCanvas',
  setup(props, { slots }) {
    const containerRef = ref<HTMLElement | null>(null)
    const sceneStore = useSceneStore()
    const { t } = useI18n()

    // 初始化Three.js场景
    const {
      scene,
      camera,
      renderer,
      controls,
      clock,
      setAutoRotate,
      setCameraPosition,
      getScene,
      getCamera,
      getRenderer,
      getControls,
      getClock
    } = useThreeScene({
      container: containerRef,
      antialias: true,
      alpha: false,
      autoRotate: sceneStore.isAutoRotate,
      autoRotateSpeed: 0.5
    })

    // 提供Three.js对象给子组件
    provide('threeScene', scene)
    provide('threeCamera', camera)
    provide('threeRenderer', renderer)
    provide('threeControls', controls)
    provide('threeClock', clock)
    provide('getThreeScene', getScene)
    provide('getThreeCamera', getCamera)
    provide('getThreeRenderer', getRenderer)
    provide('getThreeControls', getControls)
    provide('getThreeClock', getClock)

    // 监听自动旋转变化
    const unwatchAutoRotate = sceneStore.$subscribe((_, state) => {
      setAutoRotate(state.isAutoRotate)
    })

    onBeforeUnmount(() => {
      unwatchAutoRotate()
    })

    return () => (
      <div ref={containerRef} class="three-canvas">
        {slots.default?.()}
        {sceneStore.isLoading && (
          <div class="three-canvas__loading">
            <div class="three-canvas__loading-content">
              <div class="three-canvas__loading-spinner" />
              <div class="three-canvas__loading-text">
                {t(sceneStore.loadingStage)}
              </div>
              <div class="three-canvas__loading-progress">
                <div
                  class="three-canvas__loading-progress-bar"
                  style={{ '--loading-progress': `${sceneStore.loadingProgress}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }
})
