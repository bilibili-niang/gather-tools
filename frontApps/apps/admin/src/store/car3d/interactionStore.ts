/**
 * 交互状态管理
 */

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  DoorState,
  DoorStateType,
  LightState,
  EngineStateType,
  AirflowState,
  ControlTabType,
  HotspotInteractionState,
  ParticleDensity
} from '@/types/car3d'
import type { DoorConfig, LightConfig } from '@/types/car3d'

export const useInteractionStore = defineStore('car3d-interaction', () => {
  // ========== 车门状态 ==========
  const doors = ref<DoorState[]>([])

  // 初始化车门状态
  const initDoors = (configs: DoorConfig[]) => {
    doors.value = configs.map((config) => ({
      id: config.id,
      label: config.label,
      state: 'closed' as DoorStateType,
      progress: 0,
      maxAngle: config.maxAngle,
      pivotAxis: config.pivotAxis,
      pivotPosition: config.pivotPosition
    }))
  }

  // 切换车门状态
  const toggleDoor = (doorId: string) => {
    const door = doors.value.find((d) => d.id === doorId)
    if (!door) return

    if (door.state === 'closed') {
      door.state = 'opening'
    } else if (door.state === 'open') {
      door.state = 'closing'
    }
  }

  // 更新车门动画进度
  const updateDoorProgress = (doorId: string, progress: number) => {
    const door = doors.value.find((d) => d.id === doorId)
    if (!door) return

    door.progress = progress

    if (door.state === 'opening' && progress >= 1) {
      door.state = 'open'
    } else if (door.state === 'closing' && progress <= 0) {
      door.state = 'closed'
    }
  }

  // 全部开门
  const openAllDoors = () => {
    doors.value.forEach((door) => {
      if (door.state === 'closed') {
        door.state = 'opening'
      }
    })
  }

  // 全部关门
  const closeAllDoors = () => {
    doors.value.forEach((door) => {
      if (door.state === 'open') {
        door.state = 'closing'
      }
    })
  }

  // ========== 灯光状态 ==========
  const lights = ref<LightState[]>([])

  // 初始化灯光状态
  const initLights = (configs: LightConfig[]) => {
    lights.value = configs.map((config) => ({
      id: config.id,
      label: config.label,
      type: config.type,
      isOn: config.defaultState,
      color: config.color,
      intensity: config.intensity,
      blinkInterval: config.blinkInterval
    }))
  }

  // 切换灯光
  const toggleLight = (lightId: string) => {
    const light = lights.value.find((l) => l.id === lightId)
    if (light) {
      light.isOn = !light.isOn
    }
  }

  // 设置灯光颜色
  const setLightColor = (lightId: string, color: string) => {
    const light = lights.value.find((l) => l.id === lightId)
    if (light) {
      light.color = color
    }
  }

  // 设置灯光强度
  const setLightIntensity = (lightId: string, intensity: number) => {
    const light = lights.value.find((l) => l.id === lightId)
    if (light) {
      light.intensity = intensity
    }
  }

  // ========== 引擎状态 ==========
  const engineState = ref<EngineStateType>('off')
  const rpm = ref(0)

  // 启动引擎
  const startEngine = () => {
    if (engineState.value === 'off') {
      engineState.value = 'starting'
      // 动画完成后会调用 setEngineRunning
    }
  }

  // 设置引擎运行状态
  const setEngineRunning = () => {
    engineState.value = 'running'
  }

  // 停止引擎
  const stopEngine = () => {
    if (engineState.value === 'running') {
      engineState.value = 'stopping'
      // 动画完成后会调用 setEngineOff
    }
  }

  // 设置引擎关闭状态
  const setEngineOff = () => {
    engineState.value = 'off'
    rpm.value = 0
  }

  // 更新转速
  const updateRpm = (value: number) => {
    rpm.value = value
  }

  // ========== 气流模拟状态 ==========
  const airflow = ref<AirflowState>({
    enabled: false,
    windSpeed: 60,
    particleDensity: 'medium',
    showTurbulence: true
  })

  // 切换气流模拟
  const toggleAirflow = () => {
    airflow.value.enabled = !airflow.value.enabled
  }

  // 设置风速
  const setWindSpeed = (speed: number) => {
    airflow.value.windSpeed = speed
  }

  // 设置粒子密度
  const setParticleDensity = (density: ParticleDensity) => {
    airflow.value.particleDensity = density
  }

  // 切换湍流显示
  const toggleTurbulence = () => {
    airflow.value.showTurbulence = !airflow.value.showTurbulence
  }

  // ========== 控制面板状态 ==========
  const activeTab = ref<ControlTabType>('door')

  // 设置活动标签
  const setActiveTab = (tab: ControlTabType) => {
    activeTab.value = tab
  }

  // ========== 热点交互状态 ==========
  const hotspotState = ref<HotspotInteractionState>({
    activeHotspotId: null,
    isTourActive: false,
    currentTourIndex: 0
  })

  // 激活热点
  const activateHotspot = (hotspotId: string) => {
    hotspotState.value.activeHotspotId = hotspotId
  }

  // 关闭热点
  const deactivateHotspot = () => {
    hotspotState.value.activeHotspotId = null
  }

  // 开始导览
  const startHotspotTour = () => {
    hotspotState.value.isTourActive = true
    hotspotState.value.currentTourIndex = 0
  }

  // 停止导览
  const stopHotspotTour = () => {
    hotspotState.value.isTourActive = false
    hotspotState.value.currentTourIndex = 0
  }

  // 下一个热点
  const nextHotspot = (total: number) => {
    if (hotspotState.value.currentTourIndex < total - 1) {
      hotspotState.value.currentTourIndex++
    } else {
      hotspotState.value.currentTourIndex = 0
    }
  }

  // 计算属性
  const isEngineRunning = computed(
    () => engineState.value === 'running' || engineState.value === 'starting'
  )

  const isAnyDoorOpen = computed(() =>
    doors.value.some((d) => d.state === 'open' || d.state === 'opening')
  )

  return {
    // 车门
    doors,
    initDoors,
    toggleDoor,
    updateDoorProgress,
    openAllDoors,
    closeAllDoors,
    // 灯光
    lights,
    initLights,
    toggleLight,
    setLightColor,
    setLightIntensity,
    // 引擎
    engineState,
    rpm,
    startEngine,
    setEngineRunning,
    stopEngine,
    setEngineOff,
    updateRpm,
    isEngineRunning,
    // 气流
    airflow,
    toggleAirflow,
    setWindSpeed,
    setParticleDensity,
    toggleTurbulence,
    // 控制面板
    activeTab,
    setActiveTab,
    // 热点
    hotspotState,
    activateHotspot,
    deactivateHotspot,
    startHotspotTour,
    stopHotspotTour,
    nextHotspot,
    // 计算属性
    isAnyDoorOpen
  }
})
