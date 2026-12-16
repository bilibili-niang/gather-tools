/**
 * 环境切换管理
 */

import { watch, type Ref } from 'vue'
import * as THREE from 'three'
import type { EnvironmentType, EnvironmentConfig } from '@/types/car3d'
import { bridgeT } from '@pkg/utils'

export interface UseEnvironmentOptions {
  scene: Ref<THREE.Scene | null>
  environment: Ref<EnvironmentType>
}

/**
 * 本批环境配置类型：剔除从未接线的 hdriPath（无任何 HDRI 加载逻辑），
 * 增加背景色配置（替代 updateEnvironment 里 night/rain 的硬编码特例）
 */
type EnvConfig = Omit<EnvironmentConfig, 'hdriPath'> & { backgroundColor?: string }

export function useEnvironment(options: UseEnvironmentOptions) {
  const { scene, environment } = options

  // 环境配置
  const environmentConfigs: Record<EnvironmentType, EnvConfig> = {
    showroom: {
      type: 'showroom',
      label: bridgeT('car3d.ui.environment.showroom', '展厅'),
      ambientIntensity: 0.4,
      directionalIntensity: 1.0,
      directionalColor: '#ffffff',
      groundColor: '#1a1a2e'
    },
    'city-day': {
      type: 'city-day',
      label: bridgeT('car3d.ui.environment.cityDay', '城市白天'),
      ambientIntensity: 0.6,
      directionalIntensity: 1.2,
      directionalColor: '#ffffff',
      groundColor: '#2a2a3e'
    },
    'city-dusk': {
      type: 'city-dusk',
      label: bridgeT('car3d.ui.environment.cityDusk', '城市黄昏'),
      ambientIntensity: 0.3,
      directionalIntensity: 0.8,
      directionalColor: '#ffaa66',
      groundColor: '#1a1a2e'
    },
    night: {
      type: 'night',
      label: bridgeT('car3d.ui.environment.night', '夜景'),
      ambientIntensity: 0.1,
      directionalIntensity: 0.3,
      directionalColor: '#6688cc',
      groundColor: '#0a0a14',
      backgroundColor: '#0a0a14'
    },
    track: {
      type: 'track',
      label: bridgeT('car3d.ui.environment.track', '赛道'),
      ambientIntensity: 0.5,
      directionalIntensity: 1.5,
      directionalColor: '#ffffff',
      groundColor: '#333344'
    },
    rain: {
      type: 'rain',
      label: bridgeT('car3d.ui.environment.rain', '雨天'),
      ambientIntensity: 0.2,
      directionalIntensity: 0.5,
      directionalColor: '#8899bb',
      groundColor: '#111122',
      backgroundColor: '#0a0a14',
      fogColor: '#334455',
      fogNear: 5,
      fogFar: 30
    },
    snow: {
      type: 'snow',
      label: bridgeT('car3d.ui.environment.snow', '雪地'),
      ambientIntensity: 0.6,
      directionalIntensity: 0.8,
      directionalColor: '#aabbcc',
      groundColor: '#ccccdd'
    }
  }

  // 更新环境光照
  const updateEnvironment = (envType: EnvironmentType) => {
    if (!scene.value) return

    const config = environmentConfigs[envType]

    // 更新环境光
    const ambientLight = scene.value.children.find(
      (child) => child instanceof THREE.AmbientLight
    ) as THREE.AmbientLight
    if (ambientLight) {
      ambientLight.intensity = config.ambientIntensity
    }

    // 更新方向光
    const directionalLight = scene.value.children.find(
      (child) => child instanceof THREE.DirectionalLight
    ) as THREE.DirectionalLight
    if (directionalLight) {
      directionalLight.intensity = config.directionalIntensity
      directionalLight.color.set(config.directionalColor)
    }

    // 更新地面颜色
    const ground = scene.value.children.find(
      (child) => child instanceof THREE.Mesh && child.geometry instanceof THREE.CircleGeometry
    ) as THREE.Mesh
    if (ground && ground.material instanceof THREE.MeshStandardMaterial) {
      ground.material.color.set(config.groundColor)
    }

    // 更新雾效
    if (config.fogColor) {
      scene.value.fog = new THREE.Fog(config.fogColor, config.fogNear!, config.fogFar!)
    } else {
      scene.value.fog = null
    }

    // 更新背景色（配置驱动，原先 night/rain 硬编码特例已收进 environmentConfigs）
    if (config.backgroundColor) {
      scene.value.background = new THREE.Color(config.backgroundColor)
    } else {
      scene.value.background = null
    }
  }

  // 监听环境变化
  watch(environment, (newEnv) => {
    updateEnvironment(newEnv)
  })

  // 获取环境配置
  const getEnvironmentConfig = (envType: EnvironmentType): EnvConfig => {
    return environmentConfigs[envType]
  }

  // 获取所有环境配置
  const getAllEnvironmentConfigs = (): EnvConfig[] => {
    return Object.values(environmentConfigs)
  }

  return {
    environmentConfigs,
    updateEnvironment,
    getEnvironmentConfig,
    getAllEnvironmentConfigs
  }
}
