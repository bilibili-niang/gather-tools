/**
 * 车型数据状态管理
 */

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { CarModel, CarColor } from '@/types/car3d'
import { mockCarModels, fetchCarModels, fetchCarDetail } from '@/api/car3d/carApi'

export const useCarStore = defineStore('car3d-car', () => {
  // 状态
  const carList = ref<CarModel[]>([])
  const currentCar = ref<CarModel | null>(null)
  const selectedColor = ref<CarColor | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)

  // 计算属性
  const currentCarColors = computed(() => currentCar.value?.colors ?? [])
  const currentCarDoors = computed(() => currentCar.value?.doors ?? [])
  const currentCarLights = computed(() => currentCar.value?.lights ?? [])
  const currentCarHotspots = computed(() => currentCar.value?.hotspots ?? [])
  const currentCarSpecs = computed(() => currentCar.value?.specs ?? null)

  // 获取车型列表
  const fetchCars = async () => {
    loading.value = true
    error.value = null
    try {
      carList.value = await fetchCarModels()
    } catch (e) {
      error.value = e instanceof Error ? e.message : '获取车型列表失败'
      console.error('获取车型列表失败:', e)
    } finally {
      loading.value = false
    }
  }

  // 选择车型
  const selectCar = async (id: string) => {
    loading.value = true
    error.value = null
    try {
      const car = await fetchCarDetail(id)
      if (car) {
        currentCar.value = car
        // 默认选择第一个颜色
        if (car.colors.length > 0 && !selectedColor.value) {
          selectedColor.value = car.colors[0]
        }
      } else {
        error.value = `未找到车型: ${id}`
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : '获取车型详情失败'
      console.error('获取车型详情失败:', e)
    } finally {
      loading.value = false
    }
  }

  // 选择颜色
  const selectColor = (color: CarColor) => {
    selectedColor.value = color
  }

  // 初始化
  const init = async () => {
    await fetchCars()
    if (carList.value.length > 0) {
      await selectCar(carList.value[0].id)
    }
  }

  return {
    // 状态
    carList,
    currentCar,
    selectedColor,
    loading,
    error,
    // 计算属性
    currentCarColors,
    currentCarDoors,
    currentCarLights,
    currentCarHotspots,
    currentCarSpecs,
    // 方法
    fetchCars,
    selectCar,
    selectColor,
    init
  }
})
