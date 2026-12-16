/**
 * 热点标注组件
 */

import { defineComponent, inject, type Ref, watch, onMounted, onBeforeUnmount } from 'vue'
import * as THREE from 'three'
import { useCarStore, useInteractionStore } from '@/store/car3d'
import type { Hotspot } from '@/types/car3d'

export default defineComponent({
  name: 'HotspotMarker',
  setup() {
    const carStore = useCarStore()
    const interactionStore = useInteractionStore()

    // 获取Three.js场景
    const scene = inject<Ref<THREE.Scene | null>>('threeScene')

    if (!scene) {
      console.error('ThreeCanvas scene not provided')
      return
    }

    // 热点标记对象（mesh + 各自的呼吸动画帧循环 id，便于取消）
    interface HotspotMarkerInstance {
      mesh: THREE.Mesh
      rafId: number
    }
    const hotspotMarkers: HotspotMarkerInstance[] = []

    // 创建热点标记
    const createHotspotMarker = (hotspot: Hotspot): HotspotMarkerInstance => {
      // 创建球体标记
      const geometry = new THREE.SphereGeometry(0.08, 16, 16)
      const material = new THREE.MeshStandardMaterial({
        color: 0x00d4ff,
        emissive: 0x00d4ff,
        emissiveIntensity: 0.5,
        transparent: true,
        opacity: 0.8
      })

      const marker = new THREE.Mesh(geometry, material)
      marker.position.set(...hotspot.position)
      marker.userData = { hotspotId: hotspot.id, hotspot }

      const instance: HotspotMarkerInstance = { mesh: marker, rafId: 0 }

      // 添加呼吸动画（每帧 id 回写 instance，disposeMarkers 可取消）
      const animate = () => {
        const time = Date.now() * 0.001
        const scale = 1 + Math.sin(time * 2) * 0.2
        marker.scale.set(scale, scale, scale)
        material.opacity = 0.6 + Math.sin(time * 2) * 0.4
        instance.rafId = requestAnimationFrame(animate)
      }
      animate()

      return instance
    }

    // 清理全部标记：先取消呼吸动画帧循环，再移除并释放资源
    const disposeMarkers = () => {
      hotspotMarkers.forEach(({ mesh, rafId }) => {
        cancelAnimationFrame(rafId)
        scene.value?.remove(mesh)
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      })
      hotspotMarkers.length = 0
    }

    // 更新热点标记
    const updateHotspotMarkers = () => {
      if (!scene.value || !carStore.currentCar) return

      // 移除旧标记（重建前先取消帧循环，避免闭包继续写已 dispose 的材质）
      disposeMarkers()

      // 创建新标记
      carStore.currentCarHotspots.forEach((hotspot) => {
        const instance = createHotspotMarker(hotspot)
        scene.value!.add(instance.mesh)
        hotspotMarkers.push(instance)
      })
    }

    // 监听车型变化
    watch(
      () => carStore.currentCar,
      () => {
        updateHotspotMarkers()
      },
      { immediate: true }
    )

    // 清理
    onBeforeUnmount(() => {
      disposeMarkers()
    })

    return () => null // 3D组件不需要渲染任何DOM
  }
})
