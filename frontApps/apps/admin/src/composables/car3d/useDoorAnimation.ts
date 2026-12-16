/**
 * 车门动画控制
 */

import { watch, onBeforeUnmount, type Ref } from 'vue'
import * as THREE from 'three'
import gsap from 'gsap'
import type { DoorState } from '@/types/car3d'
import { useInteractionStore } from '@/store/car3d'

export interface UseDoorAnimationOptions {
  doors: Ref<DoorState[]>
  getDoorMesh: (doorId: string) => THREE.Object3D | null
}

export function useDoorAnimation(options: UseDoorAnimationOptions) {
  const { doors, getDoorMesh } = options
  const interactionStore = useInteractionStore()

  // 存储动画实例
  const animations = new Map<string, gsap.core.Tween>()

  // 执行开门动画
  const animateDoorOpen = (door: DoorState) => {
    const mesh = getDoorMesh(door.id)
    if (!mesh) return

    // 取消之前的动画
    const existingAnim = animations.get(door.id)
    if (existingAnim) {
      existingAnim.kill()
    }

    // 计算目标旋转角度（弧度）
    const targetAngle = (door.maxAngle * Math.PI) / 180

    // 创建动画
    const tween = gsap.to(mesh.rotation, {
      y: targetAngle,
      duration: 1.2,
      ease: 'power2.out',
      onUpdate: () => {
        // 更新进度
        const progress = mesh.rotation.y / targetAngle
        interactionStore.updateDoorProgress(door.id, progress)
      },
      onComplete: () => {
        interactionStore.updateDoorProgress(door.id, 1)
      }
    })

    animations.set(door.id, tween)
  }

  // 执行关门动画
  const animateDoorClose = (door: DoorState) => {
    const mesh = getDoorMesh(door.id)
    if (!mesh) return

    // 取消之前的动画
    const existingAnim = animations.get(door.id)
    if (existingAnim) {
      existingAnim.kill()
    }

    // 创建动画
    const tween = gsap.to(mesh.rotation, {
      y: 0,
      duration: 1.0,
      ease: 'power2.out',
      onUpdate: () => {
        // 更新进度
        const targetAngle = (door.maxAngle * Math.PI) / 180
        const progress = 1 - mesh.rotation.y / targetAngle
        interactionStore.updateDoorProgress(door.id, Math.max(0, progress))
      },
      onComplete: () => {
        interactionStore.updateDoorProgress(door.id, 0)
      }
    })

    animations.set(door.id, tween)
  }

  // 监听车门状态变化
  watch(
    doors,
    (newDoors) => {
      newDoors.forEach((door) => {
        if (door.state === 'opening') {
          animateDoorOpen(door)
        } else if (door.state === 'closing') {
          animateDoorClose(door)
        }
      })
    },
    { deep: true }
  )

  // 清理动画
  const dispose = () => {
    animations.forEach((anim) => anim.kill())
    animations.clear()
  }

  // 组件卸载时自动清理（与同目录其它 composable 模式一致）
  onBeforeUnmount(() => {
    dispose()
  })

  return {
    animateDoorOpen,
    animateDoorClose,
    dispose
  }
}
