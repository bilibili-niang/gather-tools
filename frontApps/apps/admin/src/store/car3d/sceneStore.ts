/**
 * 3D场景状态管理
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { EnvironmentType, CameraViewType } from '@/types/car3d'

export const useSceneStore = defineStore('car3d-scene', () => {
  // 环境状态
  const environment = ref<EnvironmentType>('showroom')
  
  // 相机视角
  const cameraView = ref<CameraViewType>('default')
  
  // 自动旋转
  const isAutoRotate = ref(true)
  
  // 全屏状态
  const isFullscreen = ref(false)
  
  // 加载进度
  const loadingProgress = ref(0)
  
  // 加载状态
  const isLoading = ref(true)
  
  // 加载阶段 key（AO/AP 批）：存 i18n key 而非中文，渲染点统一 t() 解析，切语言即时响应
  const loadingStage = ref('car3d.ui.loading.initializing')

  // 设置环境
  const setEnvironment = (env: EnvironmentType) => {
    environment.value = env
  }

  // 设置相机视角
  const setCameraView = (view: CameraViewType) => {
    cameraView.value = view
  }

  // 切换自动旋转
  const toggleAutoRotate = () => {
    isAutoRotate.value = !isAutoRotate.value
  }

  // 切换全屏
  const toggleFullscreen = () => {
    isFullscreen.value = !isFullscreen.value
  }

  // 更新加载进度
  const updateLoadingProgress = (progress: number, stage?: string) => {
    loadingProgress.value = progress
    if (stage) {
      loadingStage.value = stage
    }
  }

  // 完成加载
  const finishLoading = () => {
    loadingProgress.value = 100
    isLoading.value = false
    loadingStage.value = 'car3d.ui.loading.done'
  }

  // 重置加载状态
  const resetLoading = () => {
    loadingProgress.value = 0
    isLoading.value = true
    loadingStage.value = 'car3d.ui.loading.initializing'
  }

  return {
    // 状态
    environment,
    cameraView,
    isAutoRotate,
    isFullscreen,
    loadingProgress,
    isLoading,
    loadingStage,
    // 方法
    setEnvironment,
    setCameraView,
    toggleAutoRotate,
    toggleFullscreen,
    updateLoadingProgress,
    finishLoading,
    resetLoading
  }
})
