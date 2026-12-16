/**
 * 汽车数据API（Mock）
 */

import type { CarModel } from '@/types/car3d'

/** 基础路径，适配 Vite base 配置 */
const base = import.meta.env.BASE_URL || '/'

/** Mock车型数据 */
export const mockCarModels: CarModel[] = [
  {
    id: 'sedan-luxury-2026',
    name: '星耀 豪华版',
    brand: '星驰汽车',
    series: '星耀系列',
    year: 2026,
    slogan: '驭风而行，定义未来',
    sloganKey: 'car3d.data.slogan.sedan-luxury-2026',
    basePrice: 358000,
    currency: 'CNY',
    thumbnail: `${base}images/cars/sedan-thumb.jpg`,
    modelPath: `${base}models/sedan-luxury.glb`,
    modelLowPath: `${base}models/sedan-luxury-low.glb`,
    specs: {
      dimensions: {
        length: 5020,
        width: 1960,
        height: 1475,
        wheelbase: 3100,
        curbWeight: 2150
      },
      performance: {
        engine: '双电机四驱',
        engineKey: 'car3d.data.spec.sedan-luxury-2026.engine',
        displacement: '-',
        power: '380kW / 517hp',
        torque: '700N·m',
        acceleration: '3.8s',
        topSpeed: '250km/h',
        dragCoefficient: 0.21
      },
      battery: {
        capacity: '100kWh',
        range: '720km(CLTC)',
        chargeTime: '15min(10%-80%)'
      },
      interior: {
        seats: 'Nappa真皮，16向电动调节，加热/通风/按摩',
        seatsKey: 'car3d.data.spec.sedan-luxury-2026.seats',
        audio: '23扬声器杜比全景声',
        audioKey: 'car3d.data.spec.sedan-luxury-2026.audio',
        screen: '17.3英寸4K中控屏 + 12.3英寸仪表',
        screenKey: 'car3d.data.spec.sedan-luxury-2026.screen',
        assistant: 'AI语音助手，支持连续对话',
        assistantKey: 'car3d.data.spec.sedan-luxury-2026.assistant',
      }
    },
    colors: [
      { id: 'midnight-black', name: '午夜黑', hex: '#0a0a0a', type: 'metallic', priceModifier: 0, previewImage: '/colors/black.jpg', nameKey: 'car3d.data.color.midnight-black'},
      { id: 'pearl-white', name: '珍珠白', hex: '#f5f5f5', type: 'pearl', priceModifier: 8000, previewImage: '/colors/white.jpg', nameKey: 'car3d.data.color.pearl-white'},
      { id: 'racing-red', name: '竞速红', hex: '#c41e3a', type: 'metallic', priceModifier: 10000, previewImage: '/colors/red.jpg', nameKey: 'car3d.data.color.racing-red'},
      { id: 'tech-silver', name: '科技银', hex: '#a8a8a8', type: 'metallic', priceModifier: 0, previewImage: '/colors/silver.jpg', nameKey: 'car3d.data.color.tech-silver'},
      { id: 'ocean-blue', name: '深海蓝', hex: '#003b6d', type: 'metallic', priceModifier: 8000, previewImage: '/colors/blue.jpg', nameKey: 'car3d.data.color.ocean-blue'},
      { id: 'forest-green', name: '森林绿', hex: '#1b4d3e', type: 'metallic', priceModifier: 10000, previewImage: '/colors/green.jpg', nameKey: 'car3d.data.color.forest-green'}
    ],
    features: ['L3级自动驾驶', '空气悬架', '电吸门', '全景天幕', '数字大灯'],
    featureKeys: [
      'car3d.data.feature.sedan-luxury-2026.0', 'car3d.data.feature.sedan-luxury-2026.1',
      'car3d.data.feature.sedan-luxury-2026.2', 'car3d.data.feature.sedan-luxury-2026.3',
      'car3d.data.feature.sedan-luxury-2026.4'
    ],
    hotspots: [
      { id: 'hs-1', position: [1.2, 1.5, 2.0], title: '智能矩阵大灯', description: '采用Micro-LED技术，支持百万级像素投影，可实现路面信息实时标注。', category: 'tech', icon: 'Light', titleKey: 'car3d.data.hotspot.hs-1.title', descriptionKey: 'car3d.data.hotspot.hs-1.description'},
      { id: 'hs-2', position: [0, 0.8, 2.2], title: '主动式进气格栅', description: '根据车速和温度自动调节开合角度，优化空气动力学表现。', category: 'exterior', icon: 'WindPower', titleKey: 'car3d.data.hotspot.hs-2.title', descriptionKey: 'car3d.data.hotspot.hs-2.description'},
      { id: 'hs-3', position: [-1.0, 0.5, 0], title: '隐藏式门把手', description: '感应式弹出，降低风阻系数0.01Cd。', category: 'exterior', icon: 'Door', titleKey: 'car3d.data.hotspot.hs-3.title', descriptionKey: 'car3d.data.hotspot.hs-3.description'},
      { id: 'hs-4', position: [0, 2.0, 0], title: '激光雷达', description: '车顶128线激光雷达，探测距离300米，实现厘米级环境感知。', category: 'tech', icon: 'Radar', titleKey: 'car3d.data.hotspot.hs-4.title', descriptionKey: 'car3d.data.hotspot.hs-4.description'},
      { id: 'hs-5', position: [0, 0.3, -2.2], title: '主动式扩散器', description: '高速时自动展开，增加下压力，提升操控稳定性。', category: 'power', icon: 'TrendCharts', titleKey: 'car3d.data.hotspot.hs-5.title', descriptionKey: 'car3d.data.hotspot.hs-5.description'}
    ],
    doors: [
      { id: 'front-left', label: '左前门', maxAngle: 70, pivotAxis: [0, 1, 0], pivotPosition: [-0.9, 0.5, 1.2], animationDuration: 1.2, labelKey: 'car3d.data.door.sedan-luxury-2026.front-left'},
      { id: 'front-right', label: '右前门', maxAngle: 70, pivotAxis: [0, 1, 0], pivotPosition: [0.9, 0.5, 1.2], animationDuration: 1.2, labelKey: 'car3d.data.door.sedan-luxury-2026.front-right'},
      { id: 'rear-left', label: '左后门', maxAngle: 65, pivotAxis: [0, 1, 0], pivotPosition: [-0.9, 0.5, -0.3], animationDuration: 1.2, labelKey: 'car3d.data.door.sedan-luxury-2026.rear-left'},
      { id: 'rear-right', label: '右后门', maxAngle: 65, pivotAxis: [0, 1, 0], pivotPosition: [0.9, 0.5, -0.3], animationDuration: 1.2, labelKey: 'car3d.data.door.sedan-luxury-2026.rear-right'},
      { id: 'trunk', label: '后备箱', maxAngle: 75, pivotAxis: [1, 0, 0], pivotPosition: [0, 1.2, -2.5], animationDuration: 1.0, labelKey: 'car3d.data.door.sedan-luxury-2026.trunk'},
      { id: 'hood', label: '引擎盖', maxAngle: 45, pivotAxis: [1, 0, 0], pivotPosition: [0, 1.0, 2.0], animationDuration: 1.0, labelKey: 'car3d.data.door.sedan-luxury-2026.hood'}
    ],
    lights: [
      { id: 'headlight', label: '大灯', type: 'headlight', defaultState: false, color: '#ffffff', intensity: 2.0, labelKey: 'car3d.data.light.sedan-luxury-2026.headlight'},
      { id: 'daytime', label: '日间行车灯', type: 'daytime', defaultState: true, color: '#00d4ff', intensity: 1.0, labelKey: 'car3d.data.light.sedan-luxury-2026.daytime'},
      { id: 'taillight', label: '尾灯', type: 'taillight', defaultState: false, color: '#ff0000', intensity: 1.5, labelKey: 'car3d.data.light.sedan-luxury-2026.taillight'},
      { id: 'turn-left', label: '左转向灯', type: 'turnSignal', defaultState: false, color: '#ffaa00', intensity: 2.0, blinkInterval: 1.5, labelKey: 'car3d.data.light.sedan-luxury-2026.turn-left'},
      { id: 'turn-right', label: '右转向灯', type: 'turnSignal', defaultState: false, color: '#ffaa00', intensity: 2.0, blinkInterval: 1.5, labelKey: 'car3d.data.light.sedan-luxury-2026.turn-right'},
      { id: 'ambient', label: '氛围灯', type: 'ambient', defaultState: false, color: '#00d4ff', intensity: 0.8, labelKey: 'car3d.data.light.sedan-luxury-2026.ambient'},
      { id: 'welcome', label: '迎宾灯', type: 'welcome', defaultState: false, color: '#ffffff', intensity: 1.0, labelKey: 'car3d.data.light.sedan-luxury-2026.welcome'}
    ]
  },
  {
    id: 'suv-premium-2026',
    name: '星途 旗舰版',
    brand: '星驰汽车',
    series: '星途系列',
    year: 2026,
    slogan: '探索无界，驾驭从容',
    sloganKey: 'car3d.data.slogan.suv-premium-2026',
    basePrice: 428000,
    currency: 'CNY',
    thumbnail: `${base}images/cars/suv-thumb.jpg`,
    modelPath: `${base}models/suv-premium.glb`,
    specs: {
      dimensions: {
        length: 4900,
        width: 1980,
        height: 1720,
        wheelbase: 2900,
        curbWeight: 2350
      },
      performance: {
        engine: '双电机四驱',
        engineKey: 'car3d.data.spec.suv-premium-2026.engine',
        displacement: '-',
        power: '420kW / 571hp',
        torque: '800N·m',
        acceleration: '4.2s',
        topSpeed: '240km/h',
        dragCoefficient: 0.28
      },
      battery: {
        capacity: '120kWh',
        range: '680km(CLTC)',
        chargeTime: '18min(10%-80%)'
      },
      interior: {
        seats: 'Nappa真皮，18向电动调节，加热/通风/按摩/腿托',
        seatsKey: 'car3d.data.spec.suv-premium-2026.seats',
        audio: '25扬声器柏林之声',
        audioKey: 'car3d.data.spec.suv-premium-2026.audio',
        screen: '15.6英寸中控屏 + 12.3英寸仪表 + HUD',
        screenKey: 'car3d.data.spec.suv-premium-2026.screen',
        assistant: 'AI语音助手，支持多轮对话',
        assistantKey: 'car3d.data.spec.suv-premium-2026.assistant',
      }
    },
    colors: [
      { id: 'obsidian-black', name: '曜石黑', hex: '#050505', type: 'metallic', priceModifier: 0, previewImage: '/colors/black.jpg', nameKey: 'car3d.data.color.obsidian-black'},
      { id: 'glacier-white', name: '冰川白', hex: '#f0f0f0', type: 'pearl', priceModifier: 10000, previewImage: '/colors/white.jpg', nameKey: 'car3d.data.color.glacier-white'},
      { id: 'volcano-red', name: '火山红', hex: '#8b0000', type: 'metallic', priceModifier: 12000, previewImage: '/colors/red.jpg', nameKey: 'car3d.data.color.volcano-red'},
      { id: 'titanium-gray', name: '钛金灰', hex: '#6b6b6b', type: 'matte', priceModifier: 15000, previewImage: '/colors/gray.jpg', nameKey: 'car3d.data.color.titanium-gray'}
    ],
    features: ['全地形模式', '空气悬架', '电吸门', '全景天幕', '越野套件'],
    featureKeys: [
      'car3d.data.feature.suv-premium-2026.0', 'car3d.data.feature.suv-premium-2026.1',
      'car3d.data.feature.suv-premium-2026.2', 'car3d.data.feature.suv-premium-2026.3',
      'car3d.data.feature.suv-premium-2026.4'
    ],
    hotspots: [
      { id: 'hs-6', position: [1.3, 1.6, 2.1], title: '自适应大灯', description: '根据路况自动调节照射范围和亮度。', category: 'tech', icon: 'Light', titleKey: 'car3d.data.hotspot.hs-6.title', descriptionKey: 'car3d.data.hotspot.hs-6.description'},
      { id: 'hs-7', position: [0, 0.9, 2.3], title: '主动式进气格栅', description: '优化散热和空气动力学。', category: 'exterior', icon: 'WindPower', titleKey: 'car3d.data.hotspot.hs-7.title', descriptionKey: 'car3d.data.hotspot.hs-7.description'}
    ],
    doors: [
      { id: 'front-left', label: '左前门', maxAngle: 75, pivotAxis: [0, 1, 0], pivotPosition: [-1.0, 0.6, 1.3], animationDuration: 1.2, labelKey: 'car3d.data.door.suv-premium-2026.front-left'},
      { id: 'front-right', label: '右前门', maxAngle: 75, pivotAxis: [0, 1, 0], pivotPosition: [1.0, 0.6, 1.3], animationDuration: 1.2, labelKey: 'car3d.data.door.suv-premium-2026.front-right'},
      { id: 'rear-left', label: '左后门', maxAngle: 70, pivotAxis: [0, 1, 0], pivotPosition: [-1.0, 0.6, -0.2], animationDuration: 1.2, labelKey: 'car3d.data.door.suv-premium-2026.rear-left'},
      { id: 'rear-right', label: '右后门', maxAngle: 70, pivotAxis: [0, 1, 0], pivotPosition: [1.0, 0.6, -0.2], animationDuration: 1.2, labelKey: 'car3d.data.door.suv-premium-2026.rear-right'},
      { id: 'trunk', label: '后备箱', maxAngle: 80, pivotAxis: [1, 0, 0], pivotPosition: [0, 1.4, -2.4], animationDuration: 1.0, labelKey: 'car3d.data.door.suv-premium-2026.trunk'}
    ],
    lights: [
      { id: 'headlight', label: '大灯', type: 'headlight', defaultState: false, color: '#ffffff', intensity: 2.5, labelKey: 'car3d.data.light.suv-premium-2026.headlight'},
      { id: 'daytime', label: '日间行车灯', type: 'daytime', defaultState: true, color: '#00d4ff', intensity: 1.2, labelKey: 'car3d.data.light.suv-premium-2026.daytime'},
      { id: 'taillight', label: '尾灯', type: 'taillight', defaultState: false, color: '#ff0000', intensity: 1.8, labelKey: 'car3d.data.light.suv-premium-2026.taillight'},
      { id: 'fog-light', label: '雾灯', type: 'headlight', defaultState: false, color: '#ffffcc', intensity: 1.0, labelKey: 'car3d.data.light.suv-premium-2026.fog-light'}
    ]
  },
  {
    id: 'sport-gt-2026',
    name: '星速 GT',
    brand: '星驰汽车',
    series: '星速系列',
    year: 2026,
    slogan: '速度与激情，一触即发',
    sloganKey: 'car3d.data.slogan.sport-gt-2026',
    basePrice: 588000,
    currency: 'CNY',
    thumbnail: `${base}images/cars/sport-thumb.jpg`,
    modelPath: `${base}models/sport-gt.glb`,
    specs: {
      dimensions: {
        length: 4680,
        width: 1980,
        height: 1280,
        wheelbase: 2700,
        curbWeight: 1850
      },
      performance: {
        engine: '三电机四驱',
        engineKey: 'car3d.data.spec.sport-gt-2026.engine',
        displacement: '-',
        power: '580kW / 789hp',
        torque: '1000N·m',
        acceleration: '2.8s',
        topSpeed: '320km/h',
        dragCoefficient: 0.22
      },
      battery: {
        capacity: '80kWh',
        range: '520km(CLTC)',
        chargeTime: '12min(10%-80%)'
      },
      interior: {
        seats: '碳纤维赛车座椅，6点式安全带',
        seatsKey: 'car3d.data.spec.sport-gt-2026.seats',
        audio: '16扬声器运动音响',
        audioKey: 'car3d.data.spec.sport-gt-2026.audio',
        screen: '12.3英寸中控屏 + 8英寸仪表',
        screenKey: 'car3d.data.spec.sport-gt-2026.screen',
        assistant: '赛道模式专属助手',
        assistantKey: 'car3d.data.spec.sport-gt-2026.assistant',
      }
    },
    colors: [
      { id: 'carbon-black', name: '碳纤维黑', hex: '#1a1a1a', type: 'carbon', priceModifier: 20000, previewImage: '/colors/carbon.jpg', nameKey: 'car3d.data.color.carbon-black'},
      { id: 'racing-yellow', name: '赛道黄', hex: '#ffd700', type: 'metallic', priceModifier: 15000, previewImage: '/colors/yellow.jpg', nameKey: 'car3d.data.color.racing-yellow'},
      { id: 'electric-blue', name: '电光蓝', hex: '#0066ff', type: 'metallic', priceModifier: 12000, previewImage: '/colors/blue.jpg', nameKey: 'car3d.data.color.electric-blue'}
    ],
    features: ['赛道模式', '碳纤维车身', '主动尾翼', '陶瓷刹车', '轻量化轮毂'],
    featureKeys: [
      'car3d.data.feature.sport-gt-2026.0', 'car3d.data.feature.sport-gt-2026.1',
      'car3d.data.feature.sport-gt-2026.2', 'car3d.data.feature.sport-gt-2026.3',
      'car3d.data.feature.sport-gt-2026.4'
    ],
    hotspots: [
      { id: 'hs-8', position: [0, 1.5, -2.0], title: '主动式尾翼', description: '根据车速自动调节角度，提供最佳下压力。', category: 'power', icon: 'TrendCharts', titleKey: 'car3d.data.hotspot.hs-8.title', descriptionKey: 'car3d.data.hotspot.hs-8.description'}
    ],
    doors: [
      { id: 'front-left', label: '左车门', maxAngle: 60, pivotAxis: [0, 1, 0], pivotPosition: [-0.9, 0.5, 0.8], animationDuration: 1.0, labelKey: 'car3d.data.door.sport-gt-2026.front-left'},
      { id: 'front-right', label: '右车门', maxAngle: 60, pivotAxis: [0, 1, 0], pivotPosition: [0.9, 0.5, 0.8], animationDuration: 1.0, labelKey: 'car3d.data.door.sport-gt-2026.front-right'},
      { id: 'frunk', label: '前备箱', maxAngle: 40, pivotAxis: [1, 0, 0], pivotPosition: [0, 0.9, 2.0], animationDuration: 0.8, labelKey: 'car3d.data.door.sport-gt-2026.frunk'}
    ],
    lights: [
      { id: 'headlight', label: '大灯', type: 'headlight', defaultState: false, color: '#ffffff', intensity: 3.0, labelKey: 'car3d.data.light.sport-gt-2026.headlight'},
      { id: 'daytime', label: '日间行车灯', type: 'daytime', defaultState: true, color: '#ff6600', intensity: 1.5, labelKey: 'car3d.data.light.sport-gt-2026.daytime'},
      { id: 'taillight', label: '尾灯', type: 'taillight', defaultState: false, color: '#ff0000', intensity: 2.0, labelKey: 'car3d.data.light.sport-gt-2026.taillight'}
    ]
  }
]

/**
 * 获取车型列表
 */
export const fetchCarModels = async (): Promise<CarModel[]> => {
  return new Promise((resolve) => {
    setTimeout(() => resolve(mockCarModels), 500)
  })
}

/**
 * 获取车型详情
 */
export const fetchCarDetail = async (id: string): Promise<CarModel | undefined> => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(mockCarModels.find((car) => car.id === id))
    }, 300)
  })
}
