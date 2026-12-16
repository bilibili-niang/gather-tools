/**
 * 交互状态相关类型定义
 */

/** 车门状态 */
export type DoorStateType = 'closed' | 'opening' | 'open' | 'closing'

/** 车门状态 */
export interface DoorState {
  id: string
  label: string
  state: DoorStateType
  progress: number
  maxAngle: number
  pivotAxis: [number, number, number]
  pivotPosition: [number, number, number]
}

/** 灯光状态 */
export interface LightState {
  id: string
  label: string
  type: string
  isOn: boolean
  color: string
  intensity: number
  blinkInterval?: number
}

/** 引擎状态 */
export type EngineStateType = 'off' | 'starting' | 'running' | 'stopping'

/** 气流粒子密度 */
export type ParticleDensity = 'low' | 'medium' | 'high'

/** 气流状态 */
export interface AirflowState {
  enabled: boolean
  windSpeed: number
  particleDensity: ParticleDensity
  showTurbulence: boolean
}

/** 控制面板标签 */
export type ControlTabType = 'door' | 'light' | 'engine' | 'airflow' | 'color'

/** 热点交互状态 */
export interface HotspotInteractionState {
  activeHotspotId: string | null
  isTourActive: boolean
  currentTourIndex: number
}

/** 视角切换配置 */
export interface ViewTransitionConfig {
  duration: number
  ease: string
}

/** 音效配置 */
export interface SoundConfig {
  enabled: boolean
  volume: number
}
