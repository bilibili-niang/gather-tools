/**
 * 灯光控制
 */

import { watch, type Ref, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import type { LightState } from '@/types/car3d'
import { useInteractionStore } from '@/store/car3d'

export interface UseLightControlOptions {
  lights: Ref<LightState[]>
  scene: Ref<THREE.Scene | null>
  getLightObject: (lightId: string) => THREE.Object3D | null
}

export function useLightControl(options: UseLightControlOptions) {
  const { lights, scene, getLightObject } = options
  const interactionStore = useInteractionStore()

  // 转向灯闪烁定时器（ReturnType 双端适配：DOM lib 下 number / node types 下 Timeout）
  const blinkTimers = new Map<string, ReturnType<typeof setInterval>>()

  // 创建体积光效果
  const createVolumetricLight = (position: [number, number, number], color: string) => {
    if (!scene.value) return

    // 使用聚光灯模拟体积光
    const spotlight = new THREE.SpotLight(color, 2, 20, Math.PI / 6, 0.5, 1)
    spotlight.position.set(...position)
    spotlight.target.position.set(position[0], 0, position[2] + 5)
    spotlight.castShadow = true
    scene.value.add(spotlight)
    scene.value.add(spotlight.target)

    return spotlight
  }

  // 更新灯光状态
  const updateLight = (light: LightState) => {
    const lightObj = getLightObject(light.id)
    if (!lightObj) return

    // 更新发光材质
    if (lightObj instanceof THREE.Mesh) {
      const material = lightObj.material as THREE.MeshStandardMaterial
      if (light.isOn) {
        material.emissive.set(light.color)
        material.emissiveIntensity = light.intensity * 0.5
      } else {
        material.emissiveIntensity = 0
      }
    }
  }

  // 处理转向灯闪烁
  const handleTurnSignal = (light: LightState) => {
    // 清除现有定时器
    const existingTimer = blinkTimers.get(light.id)
    if (existingTimer) {
      clearInterval(existingTimer)
      blinkTimers.delete(light.id)
    }

    if (light.isOn && light.blinkInterval) {
      const interval = setInterval(() => {
        const lightObj = getLightObject(light.id)
        if (lightObj instanceof THREE.Mesh) {
          const material = lightObj.material as THREE.MeshStandardMaterial
          material.emissiveIntensity =
            material.emissiveIntensity > 0 ? 0 : light.intensity * 0.5
        }
      }, light.blinkInterval * 1000)

      blinkTimers.set(light.id, interval)
    }
  }

  // 监听灯光状态变化
  watch(
    lights,
    (newLights) => {
      newLights.forEach((light) => {
        updateLight(light)
        if (light.type === 'turnSignal') {
          handleTurnSignal(light)
        }
      })
    },
    { deep: true }
  )

  // 清理
  const dispose = () => {
    blinkTimers.forEach((timer) => clearInterval(timer))
    blinkTimers.clear()
  }

  onBeforeUnmount(() => {
    dispose()
  })

  return {
    updateLight,
    handleTurnSignal,
    createVolumetricLight,
    dispose
  }
}
