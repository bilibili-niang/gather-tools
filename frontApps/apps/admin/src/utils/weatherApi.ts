/**
 * Open-Meteo 天气 API 工具函数
 * 免费公共天气 API，无需 API Key
 * https://open-meteo.com/
 */
import { formatDate as coreFormatDate } from '@pkg/core'
import { bridgeT } from '@pkg/utils'

/** 天气 API 请求超时（毫秒） */
const WEATHER_API_TIMEOUT_MS = 10_000

/** 天气代码映射 */
export const weatherCodeMap: Record<number, { description: string; descriptionKey: string; icon: string }> = {
  0: { description: '晴', descriptionKey: 'weather.phenomenon.0', icon: 'sunny' },
  1: { description: '大部晴朗', descriptionKey: 'weather.phenomenon.1', icon: 'partly-cloudy' },
  2: { description: '多云', descriptionKey: 'weather.phenomenon.2', icon: 'cloudy' },
  3: { description: '阴天', descriptionKey: 'weather.phenomenon.3', icon: 'overcast' },
  45: { description: '有雾', descriptionKey: 'weather.phenomenon.45', icon: 'foggy' },
  48: { description: '沉积雾凇', descriptionKey: 'weather.phenomenon.48', icon: 'foggy' },
  51: { description: '小毛毛雨', descriptionKey: 'weather.phenomenon.51', icon: 'drizzle' },
  53: { description: '中毛毛雨', descriptionKey: 'weather.phenomenon.53', icon: 'drizzle' },
  55: { description: '大毛毛雨', descriptionKey: 'weather.phenomenon.55', icon: 'drizzle' },
  56: { description: '冻毛毛雨', descriptionKey: 'weather.phenomenon.56', icon: 'freezing-rain' },
  57: { description: '重冻毛毛雨', descriptionKey: 'weather.phenomenon.57', icon: 'freezing-rain' },
  61: { description: '小雨', descriptionKey: 'weather.phenomenon.61', icon: 'rainy' },
  63: { description: '中雨', descriptionKey: 'weather.phenomenon.63', icon: 'rainy' },
  65: { description: '大雨', descriptionKey: 'weather.phenomenon.65', icon: 'rainy' },
  66: { description: '冻雨', descriptionKey: 'weather.phenomenon.66', icon: 'freezing-rain' },
  67: { description: '重冻雨', descriptionKey: 'weather.phenomenon.67', icon: 'freezing-rain' },
  71: { description: '小雪', descriptionKey: 'weather.phenomenon.71', icon: 'snowy' },
  73: { description: '中雪', descriptionKey: 'weather.phenomenon.73', icon: 'snowy' },
  75: { description: '大雪', descriptionKey: 'weather.phenomenon.75', icon: 'snowy' },
  77: { description: '雪粒', descriptionKey: 'weather.phenomenon.77', icon: 'snowy' },
  80: { description: '小阵雨', descriptionKey: 'weather.phenomenon.80', icon: 'rainy' },
  81: { description: '中阵雨', descriptionKey: 'weather.phenomenon.81', icon: 'rainy' },
  82: { description: '大阵雨', descriptionKey: 'weather.phenomenon.82', icon: 'rainy' },
  85: { description: '小阵雪', descriptionKey: 'weather.phenomenon.85', icon: 'snowy' },
  86: { description: '大阵雪', descriptionKey: 'weather.phenomenon.86', icon: 'snowy' },
  95: { description: '雷暴', descriptionKey: 'weather.phenomenon.95', icon: 'thunderstorm' },
  96: { description: '雷暴伴小冰雹', descriptionKey: 'weather.phenomenon.96', icon: 'thunderstorm' },
  99: { description: '雷暴伴大冰雹', descriptionKey: 'weather.phenomenon.99', icon: 'thunderstorm' }
}

/** 天气场景类型（Lottie 动画用） */
export type WeatherSceneType =
  | 'sun'
  | 'partly-cloudy'
  | 'overcast'
  | 'foggy'
  | 'rain'
  | 'snow'
  | 'thunderstorm'

/** 天气强度 */
export type WeatherIntensity = 'light' | 'moderate' | 'heavy' | 'drizzle' | 'freezing'

/** 天气场景（含强度） */
export interface WeatherScene {
  scene: WeatherSceneType
  intensity: WeatherIntensity
}

/** WMO code → 场景 + 强度映射（覆盖 WMO 0-99 中本项目关心的 28 个 code） */
const weatherSceneMap: Record<number, WeatherScene> = {
  0: { scene: 'sun', intensity: 'light' },
  1: { scene: 'partly-cloudy', intensity: 'light' },
  2: { scene: 'partly-cloudy', intensity: 'light' },
  3: { scene: 'overcast', intensity: 'light' },
  45: { scene: 'foggy', intensity: 'light' },
  48: { scene: 'foggy', intensity: 'light' },
  51: { scene: 'rain', intensity: 'drizzle' },
  53: { scene: 'rain', intensity: 'drizzle' },
  55: { scene: 'rain', intensity: 'drizzle' },
  56: { scene: 'rain', intensity: 'freezing' },
  57: { scene: 'rain', intensity: 'freezing' },
  61: { scene: 'rain', intensity: 'light' },
  63: { scene: 'rain', intensity: 'moderate' },
  65: { scene: 'rain', intensity: 'heavy' },
  66: { scene: 'rain', intensity: 'freezing' },
  67: { scene: 'rain', intensity: 'freezing' },
  71: { scene: 'snow', intensity: 'light' },
  73: { scene: 'snow', intensity: 'moderate' },
  75: { scene: 'snow', intensity: 'heavy' },
  77: { scene: 'snow', intensity: 'light' },
  80: { scene: 'rain', intensity: 'light' },
  81: { scene: 'rain', intensity: 'moderate' },
  82: { scene: 'rain', intensity: 'heavy' },
  85: { scene: 'snow', intensity: 'light' },
  86: { scene: 'snow', intensity: 'heavy' },
  95: { scene: 'thunderstorm', intensity: 'moderate' },
  96: { scene: 'thunderstorm', intensity: 'heavy' },
  99: { scene: 'thunderstorm', intensity: 'heavy' }
}

/**
 * 根据 WMO weatherCode 获取场景类型与强度
 * 未知 code 降级为 overcast / light
 */
export function getWeatherScene(code: number): WeatherScene {
  return weatherSceneMap[code] || { scene: 'overcast', intensity: 'light' }
}

/** 每日天气数据 */
export interface DailyWeather {
  date: string
  weatherCode: number
  temperatureMax: number
  temperatureMin: number
  description: string
  icon: string
}

/** 每小时天气数据 */
export interface HourlyWeather {
  time: string
  temperature: number
  precipitationProbability: number
  windSpeed: number
  weatherCode: number
}

/** 天气响应数据 */
export interface WeatherResponse {
  daily: DailyWeather[]
  hourly: HourlyWeather[]
  location: {
    latitude: number
    longitude: number
    timezone: string
  }
}

/**
 * 天气现象文本助手（AO 批）：descriptionKey 优先经 t 解析，缺省回退中文 description。
 * icon/scene/intensity 为引擎比较键，不在字典化范围。
 * 与 constants/share.ts 的 tagText 同范式；组件 setup 传 t，纯函数传 bridgeT。
 */
export const weatherCodeText = (code: number, t: (key: string) => string): string => {
  const info = weatherCodeMap[code]
  return info ? (info.descriptionKey ? t(info.descriptionKey) : info.description) : ''
}

/**
 * 根据天气代码获取天气描述和图标类型
 */
export function getWeatherInfo(code: number): { description: string; icon: string } {
  return weatherCodeMap[code] || { description: bridgeT('weather.phenomenon.unknown', '未知'), icon: 'unknown' }
}

/** open-meteo /v1/forecast 响应结构（仅本文件消费的字段；external API 无类型包，按其文档定形） */
interface OpenMeteoForecastResponse {
  timezone: string
  daily: {
    time: string[]
    weather_code: number[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
  }
  hourly: {
    time: string[]
    temperature_2m: number[]
    precipitation_probability: number[]
    wind_speed_10m: number[]
    weather_code: number[]
  }
}

/**
 * 获取 7 天天气预报
 * @param latitude 纬度
 * @param longitude 经度
 */
export async function fetchWeatherForecast(
  latitude: number,
  longitude: number
): Promise<WeatherResponse> {
  const params = new URLSearchParams({
    latitude: latitude.toString(),
    longitude: longitude.toString(),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'precipitation_probability_max'
    ].join(','),
    hourly: [
      'temperature_2m',
      'precipitation_probability',
      'wind_speed_10m',
      'weather_code'
    ].join(','),
    timezone: 'auto',
    forecast_days: '7'
  })

  // 浏览器直连 open-meteo：加 AbortController 超时，统一中文错误契约
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), WEATHER_API_TIMEOUT_MS)

  let response: Response
  try {
    response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, {
      signal: controller.signal
    })
  } catch {
    throw new Error(bridgeT('weather.error.timeout', '天气服务连接超时或网络异常，请稍后重试'))
  } finally {
    window.clearTimeout(timer)
  }

  if (!response.ok) {
    throw new Error(bridgeT('weather.error.requestFailed', '天气服务请求失败（{status}）', { status: response.status }))
  }

  let data: OpenMeteoForecastResponse
  try {
    // response.json() 返回 unknown，外部 API 契约按 OpenMeteoForecastResponse 断言（接口无官方类型包）
    data = (await response.json()) as OpenMeteoForecastResponse
  } catch {
    throw new Error(bridgeT('weather.error.badFormat', '天气服务返回数据格式异常'))
  }

  // 处理每日数据
  const daily: DailyWeather[] = data.daily.time.map((date: string, index: number) => {
    const code = data.daily.weather_code[index]
    const { description, icon } = getWeatherInfo(code)
    return {
      date,
      weatherCode: code,
      temperatureMax: data.daily.temperature_2m_max[index],
      temperatureMin: data.daily.temperature_2m_min[index],
      description,
      icon
    }
  })

  // 处理每小时数据
  const hourly: HourlyWeather[] = data.hourly.time.map((time: string, index: number) => ({
    time,
    temperature: data.hourly.temperature_2m[index],
    precipitationProbability: data.hourly.precipitation_probability[index],
    windSpeed: data.hourly.wind_speed_10m[index],
    weatherCode: data.hourly.weather_code[index]
  }))

  return {
    daily,
    hourly,
    location: {
      latitude,
      longitude,
      timezone: data.timezone
    }
  }
}

/**
 * 根据日期获取当天的小时数据
 */
export function getHourlyByDate(hourly: HourlyWeather[], date: string): HourlyWeather[] {
  return hourly.filter(h => h.time.startsWith(date))
}

/**
 * 北京墙钟的 date-only 串（YYYY-MM-DD）：与 @pkg/core 展示口径一致，与浏览器时区无关
 */
const beijingDateKey = (input: string | number | Date): string => coreFormatDate(input, 'YYYY-MM-DD')

/**
 * date-only 串 → 该日历日的星期几（0=周日）。
 * 星期是纯日历属性：按 UTC 午夜解析使 UTC 字段等于日历日本身，getUTCDay 与浏览器时区无关。
 * （勿用 +08:00 标记解析——那会把 UTC 字段推到前一日 16:00，取到前一天的星期）
 */
const weekdayOfBeijingDate = (dateKey: string): number =>
  new Date(`${dateKey}T00:00:00Z`).getUTCDay()

/**
 * 格式化日期为中文（今天/明天判定与星期均按北京墙钟，date-only naive 串不按浏览器时区解释）
 */
export function formatDateChinese(dateStr: string): string {
  const dateKey = beijingDateKey(dateStr)
  const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(
    (d) => bridgeT('weather.weekday.' + d, { sun: '周日', mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六' }[d]!)
  )
  const month = Number(dateKey.slice(5, 7))
  const day = Number(dateKey.slice(8, 10))
  const weekday = weekdays[weekdayOfBeijingDate(dateKey)]

  // 北京墙钟的今天/明天 date-only 串
  const todayKey = beijingDateKey(new Date())
  const tomorrowKey = beijingDateKey(Date.now() + 24 * 60 * 60 * 1000)

  if (dateKey === todayKey) {
    return bridgeT('weather.date.today', '今天 {date}', { date: `${month}/${day} ${weekday}` })
  } else if (dateKey === tomorrowKey) {
    return bridgeT('weather.date.tomorrow', '明天 {date}', { date: `${month}/${day} ${weekday}` })
  }

  return `${month}/${day} ${weekday}`
}

/**
 * 格式化小时时间
 */
export function formatHourlyTime(timeStr: string): string {
  return coreFormatDate(timeStr, 'HH:00')
}

/**
 * 默认位置（北京）
 */
export const DEFAULT_LOCATION = {
  latitude: 39.9042,
  longitude: 116.4074,
  name: '北京'
}

/**
 * 中国主要城市列表
 */
export const CHINA_CITIES = [
  { name: '北京', latitude: 39.9042, longitude: 116.4074 },
  { name: '上海', latitude: 31.2304, longitude: 121.4737 },
  { name: '广州', latitude: 23.1291, longitude: 113.2644 },
  { name: '深圳', latitude: 22.5431, longitude: 114.0579 },
  { name: '杭州', latitude: 30.2741, longitude: 120.1551 },
  { name: '成都', latitude: 30.5728, longitude: 104.0668 },
  { name: '武汉', latitude: 30.5928, longitude: 114.3055 },
  { name: '西安', latitude: 34.3416, longitude: 108.9398 },
  { name: '南京', latitude: 32.0603, longitude: 118.7969 },
  { name: '重庆', latitude: 29.4316, longitude: 106.9123 }
]
