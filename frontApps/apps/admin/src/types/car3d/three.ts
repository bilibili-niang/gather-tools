/**
 * Three.js 相关类型定义
 */

import type { Scene, Camera, WebGLRenderer, Object3D, Group, Mesh } from 'three'

/** 环境类型 */
export type EnvironmentType =
  | 'showroom'
  | 'city-day'
  | 'city-dusk'
  | 'night'
  | 'track'
  | 'rain'
  | 'snow'

/** 相机视角类型 */
export type CameraViewType =
  | 'default'
  | 'driver'
  | 'engine'
  | 'undercarriage'
  | 'exploded'
  | 'driving'

/** 相机位置配置 */
export interface CameraPosition {
  position: [number, number, number]
  target: [number, number, number]
  fov?: number
}

/** 环境配置 */
export interface EnvironmentConfig {
  type: EnvironmentType
  label: string
  hdriPath: string
  ambientIntensity: number
  directionalIntensity: number
  directionalColor: string
  groundColor: string
  fogColor?: string
  fogNear?: number
  fogFar?: number
}

/** Three.js 场景状态 */
export interface ThreeSceneState {
  scene: Scene | null
  camera: Camera | null
  renderer: WebGLRenderer | null
  carGroup: Group | null
  isInitialized: boolean
}

/** 模型加载进度 */
export interface ModelLoadProgress {
  loaded: number
  total: number
  percentage: number
}

/** 材质参数 */
export interface MaterialParams {
  color: string
  roughness: number
  metalness: number
  clearcoat?: number
  clearcoatRoughness?: number
  iridescence?: number
}

/** 材质预设 */
export type MaterialPresetType = 'metallic' | 'matte' | 'pearl' | 'carbon'

/** 材质预设配置 */
export interface MaterialPreset {
  type: MaterialPresetType
  label: string
  params: MaterialParams
}

/** 粒子系统配置 */
export interface ParticleSystemConfig {
  count: number
  speed: number
  size: number
  color: string
  opacity: number
  lifetime: number
}
