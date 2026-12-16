/**
 * Three.js 场景初始化和管理
 */

import { shallowRef, onMounted, onBeforeUnmount, type Ref } from 'vue'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useSceneStore } from '@/store/car3d'

export interface UseThreeSceneOptions {
  container: Ref<HTMLElement | null>
  antialias?: boolean
  alpha?: boolean
  autoRotate?: boolean
  autoRotateSpeed?: number
}

export function useThreeScene(options: UseThreeSceneOptions) {
  const {
    container,
    antialias = true,
    alpha = false,
    autoRotate = true,
    autoRotateSpeed = 0.5
  } = options

  const sceneStore = useSceneStore()

  // Three.js 核心对象（使用 shallowRef 避免 Vue 响应式代理破坏 Three.js 内部属性）
  const scene = shallowRef<THREE.Scene | null>(null)
  const camera = shallowRef<THREE.PerspectiveCamera | null>(null)
  const renderer = shallowRef<THREE.WebGLRenderer | null>(null)
  const controls = shallowRef<OrbitControls | null>(null)
  const clock = shallowRef<THREE.Clock | null>(null)

  // 动画帧ID
  let animationFrameId: number | null = null

  // 初始化场景
  const initScene = () => {
    if (!container.value) return

    // 创建场景
    scene.value = new THREE.Scene()

    // 创建相机
    const aspect = container.value.clientWidth / container.value.clientHeight
    camera.value = new THREE.PerspectiveCamera(45, aspect, 0.1, 1000)
    camera.value.position.set(5, 2, 5)

    // 创建渲染器
    renderer.value = new THREE.WebGLRenderer({
      antialias,
      alpha,
      powerPreference: 'high-performance'
    })
    renderer.value.setSize(container.value.clientWidth, container.value.clientHeight)
    renderer.value.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.value.shadowMap.enabled = true
    renderer.value.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.value.toneMapping = THREE.ACESFilmicToneMapping
    renderer.value.toneMappingExposure = 1.0

    // 添加到DOM
    container.value.appendChild(renderer.value.domElement)

    // 创建控制器
    controls.value = new OrbitControls(camera.value, renderer.value.domElement)
    controls.value.enableDamping = true
    controls.value.dampingFactor = 0.05
    controls.value.autoRotate = autoRotate
    controls.value.autoRotateSpeed = autoRotateSpeed
    controls.value.minDistance = 2
    controls.value.maxDistance = 20
    controls.value.maxPolarAngle = Math.PI / 2 + 0.3 // 允许稍微低于地面
    controls.value.target.set(0, 0.5, 0)

    // 创建时钟
    clock.value = new THREE.Clock()

    // 添加基础光照
    addBasicLights()

    // 添加地面
    addGround()

    // 开始渲染循环
    animate()
  }

  // 添加基础光照
  const addBasicLights = () => {
    if (!scene.value) return

    // 环境光
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4)
    scene.value.add(ambientLight)

    // 主方向光
    const directionalLight = new THREE.DirectionalLight(0xffffff, 1.0)
    directionalLight.position.set(5, 10, 5)
    directionalLight.castShadow = true
    directionalLight.shadow.mapSize.width = 2048
    directionalLight.shadow.mapSize.height = 2048
    directionalLight.shadow.camera.near = 0.5
    directionalLight.shadow.camera.far = 50
    directionalLight.shadow.camera.left = -10
    directionalLight.shadow.camera.right = 10
    directionalLight.shadow.camera.top = 10
    directionalLight.shadow.camera.bottom = -10
    scene.value.add(directionalLight)

    // 补光
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.3)
    fillLight.position.set(-5, 5, -5)
    scene.value.add(fillLight)

    // 顶部光
    const topLight = new THREE.DirectionalLight(0xffffff, 0.5)
    topLight.position.set(0, 10, 0)
    scene.value.add(topLight)
  }

  // 添加地面
  const addGround = () => {
    if (!scene.value) return

    // 地面几何体
    const groundGeometry = new THREE.CircleGeometry(20, 64)
    const groundMaterial = new THREE.MeshStandardMaterial({
      color: 0x1a1a2e,
      roughness: 0.8,
      metalness: 0.2
    })
    const ground = new THREE.Mesh(groundGeometry, groundMaterial)
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.01
    ground.receiveShadow = true
    scene.value.add(ground)
  }

  // 动画循环
  const animate = () => {
    animationFrameId = requestAnimationFrame(animate)

    // 更新控制器
    if (controls.value) {
      controls.value.update()
    }

    // 渲染场景
    if (renderer.value && scene.value && camera.value) {
      renderer.value.render(scene.value, camera.value)
    }
  }

  // 窗口大小变化处理
  const handleResize = () => {
    if (!container.value || !camera.value || !renderer.value) return

    const width = container.value.clientWidth
    const height = container.value.clientHeight

    camera.value.aspect = width / height
    camera.value.updateProjectionMatrix()

    renderer.value.setSize(width, height)
  }

  // 设置自动旋转
  const setAutoRotate = (enabled: boolean) => {
    if (controls.value) {
      controls.value.autoRotate = enabled
    }
  }

  // 设置相机位置
  const setCameraPosition = (
    position: [number, number, number],
    target: [number, number, number],
    duration = 0.6
  ) => {
    if (!camera.value || !controls.value) return

    // 使用GSAP动画过渡（如果可用）
    // 这里先用简单实现
    camera.value.position.set(...position)
    controls.value.target.set(...target)
    controls.value.update()
  }

  // 获取场景对象（用于添加子对象）
  const getScene = () => scene.value
  const getCamera = () => camera.value
  const getRenderer = () => renderer.value
  const getControls = () => controls.value
  const getClock = () => clock.value

  // 清理资源
  const dispose = () => {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
    }

    if (controls.value) {
      controls.value.dispose()
    }

    if (renderer.value) {
      renderer.value.dispose()
      if (container.value && renderer.value.domElement.parentNode === container.value) {
        container.value.removeChild(renderer.value.domElement)
      }
    }

    if (scene.value) {
      scene.value.traverse((object) => {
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

  // 生命周期
  onMounted(() => {
    initScene()
    window.addEventListener('resize', handleResize)
  })

  onBeforeUnmount(() => {
    window.removeEventListener('resize', handleResize)
    dispose()
  })

  return {
    scene,
    camera,
    renderer,
    controls,
    clock,
    initScene,
    setAutoRotate,
    setCameraPosition,
    getScene,
    getCamera,
    getRenderer,
    getControls,
    getClock,
    dispose
  }
}
