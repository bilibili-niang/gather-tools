/**
 * 城市天气详情页
 * 路由：/weather/detail
 * 职责：按日期、城市与经纬度加载单日预报，展示温度曲线、天气指标与逐小时时间线
 * 子组件：WeatherIcon
 * 数据源：fetchWeatherForecast 及天气格式化、天气码映射工具
 */
import { computed, defineComponent, nextTick, onMounted, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { useRoute, useRouter } from 'vue-router'
import { Button, Empty } from '@pkg/ui'
import { useScrollAnimation } from '@/composables/useScrollAnimation'
import WeatherIcon from '@/components/weather/WeatherIcon'
import {
  DEFAULT_LOCATION,
  fetchWeatherForecast,
  formatDateChinese,
  formatHourlyTime,
  getHourlyByDate,
  getWeatherInfo,
  weatherCodeText,
  type DailyWeather,
  type HourlyWeather,
  type WeatherResponse
} from '@/utils/weatherApi'
import type { RouteMeta } from '@/router/routeMeta'
import '@/styles/scroll-animations.scss'
import '../detail.scss'

export default defineComponent({
  name: 'WeatherDetailPage',
  setup() {
    const { t } = useI18n();
    const route = useRoute()
    const router = useRouter()
    const loading = ref(true)
    const error = ref<string | null>(null)
    const weatherData = ref<WeatherResponse | null>(null)
    const selectedDay = ref<DailyWeather | null>(null)

    // ---- 页面状态：加载、错误、天气数据与选中日期 ----
    const { observeElements } = useScrollAnimation()

    // ---- 路由查询参数派生 ----
    const date = computed(() => (route.query.date as string) || '')
    const cityName = computed(() => (route.query.city as string) || DEFAULT_LOCATION.name)

    // ---- 天气数据读取 ----
    const loadWeather = async () => {
      if (!date.value) {
        error.value = t('weather.error.missingDate')
        loading.value = false
        return
      }

      const lat = Number(route.query.lat) || DEFAULT_LOCATION.latitude
      const lng = Number(route.query.lng) || DEFAULT_LOCATION.longitude

      loading.value = true
      error.value = null

      try {
        const data = await fetchWeatherForecast(lat, lng)
        weatherData.value = data
        selectedDay.value = data.daily.find((item) => item.date === date.value) || null
      } catch (e) {
        error.value = e instanceof Error ? e.message : t('weather.error.fetchFail')
      } finally {
        loading.value = false
        nextTick(() => {
          observeElements()
        })
      }
    }

    // ---- 逐小时数据与温度区间派生 ----
    const hourlyData = computed<HourlyWeather[]>(() => {
      if (!weatherData.value || !date.value) return []
      return getHourlyByDate(weatherData.value.hourly, date.value)
    })

    const maxTemp = computed(() => Math.max(...hourlyData.value.map((item) => item.temperature), 0))
    const minTemp = computed(() => Math.min(...hourlyData.value.map((item) => item.temperature), 0))

    // ---- 温度档位映射 ----
    const getTemperatureLevel = (temperature: number) => {
      if (temperature <= 5) {
        return { labelKey: 'weather.temp.cold', className: 'weather-temp-level--cold' }
      }
      if (temperature <= 15) {
        return { labelKey: 'weather.temp.cool', className: 'weather-temp-level--cool' }
      }
      if (temperature <= 26) {
        return { labelKey: 'weather.temp.mild', className: 'weather-temp-level--mild' }
      }
      if (temperature <= 32) {
        return { labelKey: 'weather.temp.warm', className: 'weather-temp-level--warm' }
      }
      return { labelKey: 'weather.temp.hot', className: 'weather-temp-level--hot' }
    }

    const goBack = () => {
      router.push('/weather')
    }

    onMounted(() => {
      loadWeather()
    })

    // ---- 渲染区块：返回导航、加载/错误态、首屏、温度曲线、指标与逐小时时间线 ----
    return () => (
      <div class="weather-detail-page">
        <div class="weather-detail-page__shell">
          <div class="weather-detail-page__nav" data-animate="fade-up" data-animate-delay="100">
            <Button type="link" onClick={goBack}>
              {t("weather.backList")}
            </Button>
          </div>

          {loading.value ? (
            <div class="weather-detail-page__loading">
              <div class="weather-detail-page__spinner" />
              <p>{t("weather.loadingDay")}</p>
            </div>
          ) : null}

          {!loading.value && error.value ? (
            <div class="weather-detail-page__error">
              <Empty description={error.value}>
                <Button type="primary" onClick={loadWeather}>
                  {t("weather.reload")}
                </Button>
              </Empty>
            </div>
          ) : null}

          {!loading.value && !error.value && selectedDay.value ? (
            <div class="weather-detail-page__content">
              <section class="weather-detail-hero" data-animate="fade-up" data-animate-delay="120">
                <div class="weather-detail-hero__main">
                  <div class="weather-detail-hero__icon">
                    <WeatherIcon type={selectedDay.value.icon} size={76} />
                  </div>
                  <div class="weather-detail-hero__copy">
                    <div class="weather-detail-hero__eyebrow">DETAIL WEATHER</div>
                    <h1 class="weather-detail-hero__title">{formatDateChinese(date.value)}</h1>
                    <p class="weather-detail-hero__subtitle">{cityName.value} · {weatherCodeText(selectedDay.value.weatherCode, t)}</p>
                  </div>
                </div>
                <div class="weather-detail-hero__temp">
                  <span class="weather-detail-hero__temp-main">{selectedDay.value.temperatureMax}°</span>
                  <span class="weather-detail-hero__temp-sub">{t("weather.tempLow", { t: selectedDay.value.temperatureMin })}</span>
                </div>
              </section>

              <section class="weather-detail-grid" data-animate="fade-up" data-animate-delay="180">
                <div class="weather-detail-card weather-detail-card--chart">
                  <div class="weather-detail-card__header">
                    <h2>{t("weather.curveTitle")}</h2>
                    <span>{t("weather.curveHint")}</span>
                  </div>
                  <div class="weather-temperature-legend">
                    <span class="weather-temperature-legend__item weather-temperature-legend__item--cold">{t("weather.legendCold")}</span>
                    <span class="weather-temperature-legend__item weather-temperature-legend__item--cool">{t("weather.legendCool")}</span>
                    <span class="weather-temperature-legend__item weather-temperature-legend__item--mild">{t("weather.legendMild")}</span>
                    <span class="weather-temperature-legend__item weather-temperature-legend__item--warm">{t("weather.legendWarm")}</span>
                    <span class="weather-temperature-legend__item weather-temperature-legend__item--hot">{t("weather.legendHot")}</span>
                  </div>
                  <div class="weather-hour-chart">
                    {hourlyData.value.map((hour, index) => {
                      const range = Math.max(maxTemp.value - minTemp.value, 1)
                      const height = Math.max(((hour.temperature - minTemp.value) / range) * 100, 10)
                      const level = getTemperatureLevel(hour.temperature)
                      return (
                        <div key={hour.time} class="weather-hour-chart__item" style={{ '--delay': `${index * 40}ms` }}>
                          <span class={['weather-hour-chart__value', level.className]}>{hour.temperature}°</span>
                          <div class="weather-hour-chart__bar-wrap">
                            <div class={['weather-hour-chart__bar', level.className]} style={{ '--bar-height': `${height}%` }} />
                          </div>
                          <span class="weather-hour-chart__time">{formatHourlyTime(hour.time)}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div class="weather-detail-card weather-detail-card--metrics">
                  <div class="weather-detail-card__header">
                    <h2>{t("weather.metricsTitle")}</h2>
                    <span>{t("weather.metricsHint")}</span>
                  </div>
                  <div class="weather-metrics">
                    <div class="weather-metrics__item">
                      <span class="weather-metrics__label">{t("weather.mHigh")}</span>
                      <strong class="weather-metrics__value">{selectedDay.value.temperatureMax}°</strong>
                    </div>
                    <div class="weather-metrics__item">
                      <span class="weather-metrics__label">{t("weather.mLow")}</span>
                      <strong class="weather-metrics__value">{selectedDay.value.temperatureMin}°</strong>
                    </div>
                    <div class="weather-metrics__item">
                      <span class="weather-metrics__label">{t("weather.mPeakPrecip")}</span>
                      <strong class="weather-metrics__value">{Math.max(...hourlyData.value.map((item) => item.precipitationProbability), 0)}%</strong>
                    </div>
                    <div class="weather-metrics__item">
                      <span class="weather-metrics__label">{t("weather.mPeakWind")}</span>
                      <strong class="weather-metrics__value">{Math.max(...hourlyData.value.map((item) => item.windSpeed), 0)} km/h</strong>
                    </div>
                  </div>
                </div>
              </section>

              <section class="weather-detail-timeline" data-animate="fade-up" data-animate-delay="240">
                <div class="weather-detail-card__header weather-detail-card__header--timeline">
                  <h2>{t("weather.hourlyDetailTitle")}</h2>
                  <span>{t("weather.hourlyDetailHint")}</span>
                </div>
                <div class="weather-detail-timeline__list">
                  {hourlyData.value.map((hour, index) => {
                    const info = getWeatherInfo(hour.weatherCode)
                    const level = getTemperatureLevel(hour.temperature)
                    return (
                      <div class="weather-detail-timeline__item" key={hour.time} style={{ '--delay': `${index * 36}ms` }}>
                        <div class="weather-detail-timeline__time">{formatHourlyTime(hour.time)}</div>
                        <div class="weather-detail-timeline__weather">
                          <WeatherIcon type={info.icon} size={22} animated={false} />
                          <span>{weatherCodeText(hour.weatherCode, t)}</span>
                        </div>
                        <div class={['weather-detail-timeline__metric', level.className]}>
                          {hour.temperature}° · {t(level.labelKey)}
                        </div>
                        <div class="weather-detail-timeline__metric">{t("weather.precip", { p: hour.precipitationProbability })}</div>
                        <div class="weather-detail-timeline__metric">{t("weather.wind", { v: hour.windSpeed })}</div>
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </div>
    )
  }
})

export const routeMeta: RouteMeta = {
  title: '城市天气详情',
  description: '查看指定城市的详细天气信息，包括逐小时预报、7日天气趋势、生活指数等。',
  keywords: ['天气详情', '逐小时预报', '7日天气', '生活指数'],
  order: 51,
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}
