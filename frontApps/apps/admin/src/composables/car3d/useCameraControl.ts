/**
 * 相机控制和视角切换
 */

import { watch, type Ref } from 'vue'
import * as THREE from 'three'
import gsap from 'gsap'
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { CameraViewType, CameraPosition } from '@/types/car3d'

export interface UseCameraControlOptions {
  camera: Ref<THREE.PerspectiveCamera | null>
  controls: Ref<OrbitControls | null>
  cameraView: Ref<CameraViewType>
}

export function useCameraControl(options: UseCameraControlOptions) {
  const { camera, controls, cameraView } = options

  // 预设视角配置
  const viewPresets: Record<CameraViewType, CameraPosition> = {
    default: {
      position: [5, 2, 5],
      target: [0, 0.5, 0],
      fov: 45
    },
    driver: {
      position: [-0.3, 1.5, 0.5],
      target: [0, 1.2, 2],
      fov: 60
    },
    engine: {
      position: [0, 2.5, 2.5],
      target: [0, 0.8, 2],
      fov: 50
    },
    undercarriage: {
      position: [0, 0.3, -1],
      target: [0, 0, 0],
      fov: 60
    },
    exploded: {
      position: [6, 3, 6],
      target: [0, 1, 0],
      fov: 50
    },
    driving: {
      position: [0, 1.8, -4],
      target: [0, 1, -8],
      fov: 50
    }
  }

  // 切换视角
  const switchView = (viewType: CameraViewType, duration = 0.6) => {
    if (!camera.value || !controls.value) return
    // ref 可空，gsap 异步回调内 TS 不保留 ref 非空收窄；此处捕获快照供回调使用（controls 实例与场景同生命周期，动画期间不更换）
    const controlsInstance = controls.value

    const preset = viewPresets[viewType]
    if (!preset) return

    // 临时禁用控制器自动旋转
    const wasAutoRotating = controls.value.autoRotate
    controls.value.autoRotate = false

    // 终止同对象上的旧 tween，避免连续切换视角时新旧 tween 争抢同一属性、autoRotate 恢复时机错乱
    gsap.killTweensOf(camera.value.position)
    gsap.killTweensOf(controls.value.target)
    gsap.killTweensOf(camera.value)

    // 动画过渡到目标位置
    gsap.to(camera.value.position, {
      x: preset.position[0],
      y: preset.position[1],
      z: preset.position[2],
      duration,
      ease: 'power3.inOut',
      onUpdate: () => {
        camera.value!.updateProjectionMatrix()
      }
    })

    // 动画过渡到目标看向点
    gsap.to(controlsInstance.target, {
      x: preset.target[0],
      y: preset.target[1],
      z: preset.target[2],
      duration,
      ease: 'power3.inOut',
      onComplete: () => {
        controlsInstance.update()
        // 恢复自动旋转
        controlsInstance.autoRotate = wasAutoRotating
      }
    })

    // 如果有FOV变化
    if (preset.fov && camera.value.fov !== preset.fov) {
      gsap.to(camera.value, {
        fov: preset.fov,
        duration,
        ease: 'power3.inOut',
        onUpdate: () => {
          camera.value!.updateProjectionMatrix()
        }
      })
    }
  }

  // 监听视角变化
  watch(cameraView, (newView) => {
    switchView(newView)
  })

  // 获取当前视角配置
  const getCurrentViewPreset = (): CameraPosition => {
    return viewPresets[cameraView.value]
  }

  // 重置到默认视角
  const resetToDefault = () => {
    switchView('default')
  }

  return {
    viewPresets,
    switchView,
    getCurrentViewPreset,
    resetToDefault
  }
}
