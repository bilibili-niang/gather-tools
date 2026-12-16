/**
 * 气流模拟系统
 */

import { shallowRef, watch, type Ref, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import type { AirflowState, ParticleDensity } from '@/types/car3d'

export interface UseAirflowSimulationOptions {
  scene: Ref<THREE.Scene | null>
  airflow: Ref<AirflowState>
  carGroup: Ref<THREE.Group | null>
}

export function useAirflowSimulation(options: UseAirflowSimulationOptions) {
  const { scene, airflow, carGroup } = options

  // 粒子系统（Three.js 对象使用 shallowRef 避免 Proxy 破坏）
  const particles = shallowRef<THREE.Points | null>(null)
  const particleGeometry = shallowRef<THREE.BufferGeometry | null>(null)
  const particleMaterial = shallowRef<THREE.PointsMaterial | null>(null)

  // 动画帧ID
  let animationFrameId: number | null = null

  // 碰撞检测复用的临时对象（避免逐粒子循环内反复 new）
  const carBox = new THREE.Box3()
  const particlePos = new THREE.Vector3()

  // 粒子数量配置
  const particleCounts: Record<ParticleDensity, number> = {
    low: 1000,
    medium: 3000,
    high: 5000
  }

  // 创建粒子系统
  const createParticleSystem = () => {
    if (!scene.value) return

    // 移除现有粒子
    removeParticles()

    const count = particleCounts[airflow.value.particleDensity]

    // 创建几何体
    particleGeometry.value = new THREE.BufferGeometry()

    // 粒子位置
    const positions = new Float32Array(count * 3)
    const velocities = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)

    for (let i = 0; i < count; i++) {
      // 在车身前方生成粒子
      positions[i * 3] = (Math.random() - 0.5) * 4 // x: -2 到 2
      positions[i * 3 + 1] = Math.random() * 2 + 0.5 // y: 0.5 到 2.5
      positions[i * 3 + 2] = Math.random() * 2 + 3 // z: 3 到 5 (车前方)

      // 速度
      velocities[i * 3] = (Math.random() - 0.5) * 0.1 // x 方向微小偏移
      velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.05 // y 方向微小偏移
      velocities[i * 3 + 2] = -1 // z 方向向后流动

      // 颜色（根据速度）
      const speed = airflow.value.windSpeed / 200
      colors[i * 3] = 0 // R
      colors[i * 3 + 1] = 0.4 + speed * 0.6 // G
      colors[i * 3 + 2] = 1 // B
    }

    particleGeometry.value.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    particleGeometry.value.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3))
    particleGeometry.value.setAttribute('color', new THREE.BufferAttribute(colors, 3))

    // 创建材质
    particleMaterial.value = new THREE.PointsMaterial({
      size: 0.02,
      vertexColors: true,
      transparent: true,
      opacity: 0.6,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })

    // 创建粒子系统
    particles.value = new THREE.Points(particleGeometry.value, particleMaterial.value)
    scene.value.add(particles.value)
  }

  // 更新粒子位置
  const updateParticles = () => {
    if (!particles.value || !particleGeometry.value) return

    const positions = particleGeometry.value.attributes.position.array as Float32Array
    const velocities = particleGeometry.value.attributes.velocity.array as Float32Array
    const count = positions.length / 3
    const windFactor = airflow.value.windSpeed / 100

    // 车模型包围盒每帧计算一次复用（放逐粒子循环内会对全模型 traverse 数万次）
    const hasCarBox = Boolean(carGroup.value)
    if (hasCarBox) {
      carBox.setFromObject(carGroup.value!)
    }

    for (let i = 0; i < count; i++) {
      // 更新位置
      positions[i * 3] += velocities[i * 3] * windFactor
      positions[i * 3 + 1] += velocities[i * 3 + 1] * windFactor
      positions[i * 3 + 2] += velocities[i * 3 + 2] * windFactor

      // 粒子超出范围后重置
      if (positions[i * 3 + 2] < -5) {
        positions[i * 3] = (Math.random() - 0.5) * 4
        positions[i * 3 + 1] = Math.random() * 2 + 0.5
        positions[i * 3 + 2] = Math.random() * 2 + 3
      }

      // 简单的碰撞检测（粒子靠近车身时偏转）
      if (hasCarBox) {
        particlePos.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2])

        if (carBox.containsPoint(particlePos)) {
          // 粒子在车身内部，重置到前方
          positions[i * 3] = (Math.random() - 0.5) * 4
          positions[i * 3 + 1] = Math.random() * 2 + 0.5
          positions[i * 3 + 2] = Math.random() * 2 + 3
        }
      }
    }

    particleGeometry.value.attributes.position.needsUpdate = true
  }

  // 移除粒子
  const removeParticles = () => {
    if (particles.value && scene.value) {
      scene.value.remove(particles.value)
      particles.value.geometry.dispose()
      ;(particles.value.material as THREE.Material).dispose()
      particles.value = null
    }
  }

  // 动画循环
  const animate = () => {
    if (airflow.value?.enabled) {
      updateParticles()
    }
    animationFrameId = requestAnimationFrame(animate)
  }

  // 监听气流状态变化
  watch(
    airflow,
    (newAirflow) => {
      if (newAirflow.enabled) {
        createParticleSystem()
      } else {
        removeParticles()
      }
    },
    { deep: true }
  )

  // 清理
  const dispose = () => {
    if (animationFrameId !== null) {
      cancelAnimationFrame(animationFrameId)
    }
    removeParticles()
  }

  onBeforeUnmount(() => {
    dispose()
  })

  // 开始动画循环
  animate()

  return {
    particles,
    createParticleSystem,
    removeParticles,
    dispose
  }
}
