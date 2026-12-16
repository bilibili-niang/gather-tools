/**
 * 汽车模型加载和管理
 */

import { ref, shallowRef, watch, type Ref } from 'vue'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { CarModel, CarColor } from '@/types/car3d'
import { useSceneStore } from '@/store/car3d'
import { message } from '@pkg/ui'
import { bridgeT } from '@pkg/utils'

/** Draco 解码器地址（gstatic 公网 CDN；公司网络不可达时模型加载降级占位方块，见 loadModel catch） */
const DRACO_DECODER_PATH = 'https://www.gstatic.com/draco/versioned/decoders/1.5.6/'

export interface UseCarModelOptions {
  scene: Ref<THREE.Scene | null>
  car: Ref<CarModel | null>
  selectedColor: Ref<CarColor | null>
}

export function useCarModel(options: UseCarModelOptions) {
  const { scene, car, selectedColor } = options

  const sceneStore = useSceneStore()

  // 模型相关（Three.js 对象使用 shallowRef 避免 Proxy 破坏）
  const carGroup = shallowRef<THREE.Group | null>(null)
  const carBodyMeshes = shallowRef<THREE.Mesh[]>([])
  const isLoading = ref(false)
  const loadingProgress = ref(0)

  // 加载器
  let gltfLoader: GLTFLoader | null = null
  let dracoLoader: DRACOLoader | null = null

  // 初始化加载器
  const initLoaders = () => {
    dracoLoader = new DRACOLoader()
    dracoLoader.setDecoderPath(DRACO_DECODER_PATH)

    gltfLoader = new GLTFLoader()
    gltfLoader.setDRACOLoader(dracoLoader)
  }

  // 加载模型
  const loadModel = async (modelPath: string) => {
    if (!scene.value || !gltfLoader) return

    isLoading.value = true
    loadingProgress.value = 0
    sceneStore.updateLoadingProgress(0, 'car3d.ui.loading.modeling')

    try {
      // 移除旧模型
      if (carGroup.value) {
        scene.value.remove(carGroup.value)
        disposeModel()
      }

      // 加载新模型
      const gltf = await new Promise<GLTF>((resolve, reject) => {
        gltfLoader!.load(
          modelPath,
          (gltf) => resolve(gltf),
          (progress) => {
            const percent = (progress.loaded / progress.total) * 100
            loadingProgress.value = percent
            sceneStore.updateLoadingProgress(percent, 'car3d.ui.loading.modeling')
          },
          (error) => reject(error)
        )
      })

      // 创建模型组
      carGroup.value = new THREE.Group()
      carGroup.value.add(gltf.scene)

      // 设置模型属性
      const meshes: THREE.Mesh[] = []
      gltf.scene.traverse((child: THREE.Object3D) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = true
          child.receiveShadow = true

          // 收集车身网格（用于颜色切换）
          if (child.name.includes('body') || child.name.includes('Body')) {
            meshes.push(child)
          }
        }
      })
      carBodyMeshes.value = meshes

      // 添加到场景
      scene.value.add(carGroup.value)

      // 应用当前颜色
      if (selectedColor.value) {
        applyColor(selectedColor.value)
      }

      sceneStore.updateLoadingProgress(100, 'car3d.ui.loading.done')
    } catch (error) {
      console.error(bridgeT('car3d.ui.loading.failLog', '模型加载失败:'), error)
      sceneStore.updateLoadingProgress(0, 'car3d.ui.loading.failed')
      message.warning(
        bridgeT('car3d.ui.loading.failTip', '模型加载失败：Draco 解码器（gstatic CDN）或模型文件下载失败，已临时展示占位模型')
      )

      // 创建占位模型
      createPlaceholderModel()
    } finally {
      isLoading.value = false
    }
  }

  // 创建占位模型（当真实模型加载失败时）
  const createPlaceholderModel = () => {
    if (!scene.value) return

    // 移除旧模型
    if (carGroup.value) {
      scene.value.remove(carGroup.value)
    }

    carGroup.value = new THREE.Group()

    // 车身
    const bodyGeometry = new THREE.BoxGeometry(2, 0.8, 4.5)
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      metalness: 0.9,
      roughness: 0.1
    })
    const body = new THREE.Mesh(bodyGeometry, bodyMaterial)
    body.position.y = 0.6
    body.castShadow = true
    carGroup.value.add(body)

    // 车顶
    const roofGeometry = new THREE.BoxGeometry(1.8, 0.6, 2.5)
    const roofMaterial = new THREE.MeshStandardMaterial({
      color: 0x00d4ff,
      metalness: 0.9,
      roughness: 0.1
    })
    const roof = new THREE.Mesh(roofGeometry, roofMaterial)
    roof.position.set(0, 1.2, -0.3)
    roof.castShadow = true
    carGroup.value.add(roof)

    // 车轮
    const wheelGeometry = new THREE.CylinderGeometry(0.35, 0.35, 0.25, 32)
    const wheelMaterial = new THREE.MeshStandardMaterial({
      color: 0x333333,
      metalness: 0.5,
      roughness: 0.5
    })

    const wheelPositions: [number, number, number][] = [
      [-0.9, 0.35, 1.3],
      [0.9, 0.35, 1.3],
      [-0.9, 0.35, -1.3],
      [0.9, 0.35, -1.3]
    ]

    wheelPositions.forEach((position) => {
      const wheel = new THREE.Mesh(wheelGeometry, wheelMaterial)
      wheel.rotation.z = Math.PI / 2
      wheel.position.set(...position)
      wheel.castShadow = true
      carGroup.value!.add(wheel)
    })

    // 车灯
    const lightGeometry = new THREE.SphereGeometry(0.15, 16, 16)
    const headlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.5
    })
    const taillightMaterial = new THREE.MeshStandardMaterial({
      color: 0xff0000,
      emissive: 0xff0000,
      emissiveIntensity: 0.3
    })

    // 前灯
    const headlightLeft = new THREE.Mesh(lightGeometry, headlightMaterial)
    headlightLeft.position.set(-0.7, 0.6, 2.3)
    carGroup.value.add(headlightLeft)

    const headlightRight = new THREE.Mesh(lightGeometry, headlightMaterial)
    headlightRight.position.set(0.7, 0.6, 2.3)
    carGroup.value.add(headlightRight)

    // 尾灯
    const taillightLeft = new THREE.Mesh(lightGeometry, taillightMaterial)
    taillightLeft.position.set(-0.7, 0.6, -2.3)
    carGroup.value.add(taillightLeft)

    const taillightRight = new THREE.Mesh(lightGeometry, taillightMaterial)
    taillightRight.position.set(0.7, 0.6, -2.3)
    carGroup.value.add(taillightRight)

    scene.value.add(carGroup.value)

    // 收集车身网格
    carBodyMeshes.value = [body, roof]
  }

  // 应用颜色
  const applyColor = (color: CarColor) => {
    const materialParams: Record<string, number> = {}

    // 根据颜色类型设置材质参数
    switch (color.type) {
      case 'metallic':
        materialParams.roughness = 0.2
        materialParams.metalness = 0.9
        break
      case 'matte':
        materialParams.roughness = 0.8
        materialParams.metalness = 0.1
        break
      case 'pearl':
        materialParams.roughness = 0.3
        materialParams.metalness = 0.7
        break
      case 'carbon':
        materialParams.roughness = 0.4
        materialParams.metalness = 0.3
        break
    }

    // 应用到所有车身网格
    carBodyMeshes.value.forEach((mesh) => {
      if (mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.color.set(color.hex)
        mesh.material.roughness = materialParams.roughness
        mesh.material.metalness = materialParams.metalness
        mesh.material.needsUpdate = true
      }
    })
  }

  // 按名称在车模型中查找网格（大小写不敏感的包含匹配）
  const findMeshByName = (name: string): THREE.Object3D | null => {
    if (!carGroup.value) return null

    let found: THREE.Object3D | null = null
    carGroup.value.traverse((child) => {
      if (child.name.toLowerCase().includes(name.toLowerCase())) {
        found = child
      }
    })
    return found
  }

  // 获取车门网格
  const getDoorMesh = (doorId: string): THREE.Object3D | null => findMeshByName(doorId)

  // 获取灯光对象
  const getLightObject = (lightId: string): THREE.Object3D | null => findMeshByName(lightId)

  // 释放模型资源
  const disposeModel = () => {
    carBodyMeshes.value = []

    if (carGroup.value) {
      carGroup.value.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose()
          if (Array.isArray(object.material)) {
            object.material.forEach((material) => material.dispose())
          } else {
            object.material.dispose()
          }
        }
      })
    }
  }

  // 监听车型变化
  watch(
    car,
    (newCar) => {
      if (newCar) {
        loadModel(newCar.modelPath)
      }
    },
    { immediate: true }
  )

  // 监听颜色变化
  watch(selectedColor, (newColor) => {
    if (newColor) {
      applyColor(newColor)
    }
  })

  // 初始化
  initLoaders()

  return {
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
  }
}
