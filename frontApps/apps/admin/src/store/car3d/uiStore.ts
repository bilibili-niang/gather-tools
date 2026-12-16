/**
 * UI状态管理
 */

import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUiStore = defineStore('car3d-ui', () => {
  // 显示加载页面
  const showLoading = ref(true)

  // 参数面板是否展开
  const isSpecPanelOpen = ref(false)

  // 显示控制面板
  const showControlPanel = ref(true)

  // 显示导航栏
  const showNavBar = ref(true)

  // 移动端抽屉是否打开
  const isMobileDrawerOpen = ref(false)

  // 设置加载页面显示
  const setShowLoading = (show: boolean) => {
    showLoading.value = show
  }

  // 切换参数面板
  const toggleSpecPanel = () => {
    isSpecPanelOpen.value = !isSpecPanelOpen.value
  }

  // 设置参数面板状态
  const setSpecPanelOpen = (open: boolean) => {
    isSpecPanelOpen.value = open
  }

  // 切换控制面板显示
  const toggleControlPanel = () => {
    showControlPanel.value = !showControlPanel.value
  }

  // 切换导航栏显示
  const toggleNavBar = () => {
    showNavBar.value = !showNavBar.value
  }

  // 切换移动端抽屉
  const toggleMobileDrawer = () => {
    isMobileDrawerOpen.value = !isMobileDrawerOpen.value
  }

  // 关闭移动端抽屉
  const closeMobileDrawer = () => {
    isMobileDrawerOpen.value = false
  }

  return {
    // 状态
    showLoading,
    isSpecPanelOpen,
    showControlPanel,
    showNavBar,
    isMobileDrawerOpen,
    // 方法
    setShowLoading,
    toggleSpecPanel,
    setSpecPanelOpen,
    toggleControlPanel,
    toggleNavBar,
    toggleMobileDrawer,
    closeMobileDrawer
  }
})
