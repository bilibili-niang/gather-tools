/**
 * 汽车模型组件
 */

import { defineComponent, inject, toRef, type Ref, watch, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { useCarStore, useSceneStore, useInteractionStore } from '@/store/car3d'
import { useCarModel, useDoorAnimation, useLightControl } from '@/composables/car3d'

export default defineComponent({
  name: 'CarModel',
  setup() {
    const carStore = useCarStore()
    const sceneStore = useSceneStore()
    const interactionStore = useInteractionStore()

    // 获取Three.js场景
    const scene = inject<Ref<THREE.Scene | null>>('threeScene')

    if (!scene) {
      console.error('ThreeCanvas scene not provided')
      return
    }

    // 初始化模型管理
    const {
      carGroup,
      carBodyMeshes,
      isLoading,
      loadingProgress,
      loadModel,
      applyColor,
      getDoorMesh,
      getLightObject,
      createPlaceholderModel,
      disposeModel
    } = useCarModel({
      scene,
      car: toRef(carStore, 'currentCar'),
      selectedColor: toRef(carStore, 'selectedColor')
    })

    // 初始化车门动画
    const { dispose: disposeDoorAnimation } = useDoorAnimation({
      doors: interactionStore.doors as any,
      getDoorMesh
    })

    // 初始化灯光控制
    const { dispose: disposeLightControl } = useLightControl({
      lights: interactionStore.lights as any,
      scene,
      getLightObject
    })

    // 初始化车门和灯光状态
    watch(
      () => carStore.currentCar,
      (newCar) => {
        if (newCar) {
          interactionStore.initDoors(newCar.doors)
          interactionStore.initLights(newCar.lights)
        }
      },
      { immediate: true }
    )

    // 清理
    onBeforeUnmount(() => {
      disposeDoorAnimation()
      disposeLightControl()
      disposeModel()
    })

    return () => null // 3D组件不需要渲染任何DOM
  }
})
