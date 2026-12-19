/**
 * 实时天气预报页
 * 路由：/weather
 * 职责：定位或选择城市、加载预报、展开每日分时预览并跳转天气详情
 * 子组件：LandingHeader、WeatherHero、CitySwitcher、WeatherDayCard
 * 数据源：fetchWeatherForecast、CHINA_CITIES、DEFAULT_LOCATION
 */
import { computed, defineComponent, onMounted, ref, watch } from 'vue'
import { useI18n } from "vue-i18n";
import { useRouter } from 'vue-router'
import { Button, Empty } from '@pkg/ui'
import { useGsapList } from '@pkg/utils'
import { useScrollAnimation } from '@/composables/useScrollAnimation'
import WeatherHero from './components/WeatherHero'
import CitySwitcher from './components/CitySwitcher'
import WeatherDayCard from './components/WeatherDayCard'
import {
  CHINA_CITIES,
  DEFAULT_LOCATION,
  fetchWeatherForecast,
  type HourlyWeather,
  type WeatherResponse
} from '@/utils/weatherApi'
import type { RouteMeta } from '@/router/routeMeta'
import '@/styles/scroll-animations.scss'
import LandingHeader from '@/components/landing/LandingHeader'
import './index.scss'

export default defineComponent({
  name: 'WeatherList',
  setup() {
    const { t } = useI18n();
    const router = useRouter()
    const loading = ref(true)
    const error = ref<string | null>(null)
    const weatherData = ref<WeatherResponse | null>(null)
    const selectedCity = ref(DEFAULT_LOCATION)
    const expandedDate = ref<string | null>(null)
    const isSwitchingCity = ref(false)

    // ---- 页面状态：加载、错误、天气数据、当前城市、展开日期与城市切换态 ----

    const { observeElements } = useScrollAnimation()
    const { animate } = useGsapList('.weather-day-card', {
      duration: 0.55,
      stagger: 0.08,
      ease: 'power2.out'
    })

    // ---- 派生天气数据 ----
    const todayWeather = computed(() => weatherData.value?.daily?.[0] || null)

    // ---- 定位结果与内置城市匹配 ----
    const findNearestCity = (latitude: number, longitude: number) => {
      const distance = (cityLat: number, cityLng: number) => {
        const dx = cityLat - latitude
        const dy = cityLng - longitude
        return Math.sqrt(dx * dx + dy * dy)
      }

      return CHINA_CITIES.reduce((nearest, city) => {
        if (!nearest) return city
        return distance(city.latitude, city.longitude) < distance(nearest.latitude, nearest.longitude)
          ? city
          : nearest
      }, CHINA_CITIES[0])
    }

    const resolveInitialCity = async () => {
      if (!navigator.geolocation) {
        return DEFAULT_LOCATION
      }

      return new Promise<(typeof CHINA_CITIES)[number]>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const city = findNearestCity(position.coords.latitude, position.coords.longitude)
            resolve(city)
          },
          () => resolve(DEFAULT_LOCATION),
          {
            enableHighAccuracy: false,
            timeout: 4000,
            maximumAge: 1000 * 60 * 30
          }
        )
      })
    }

    // ---- 天气数据读取 ----
    const loadWeather = async (latitude: number, longitude: number, isSwitch = false) => {
      loading.value = true
      if (!isSwitch) {
        error.value = null
      }
      isSwitchingCity.value = isSwitch

      try {
        const data = await fetchWeatherForecast(latitude, longitude)
        weatherData.value = data
        expandedDate.value = data.daily[0]?.date || null
      } catch (e) {
        error.value = e instanceof Error ? e.message : '获取天气数据失败'
      } finally {
        loading.value = false
        isSwitchingCity.value = false
        observeElements()
        animate()
      }
    }

    // ---- 城市切换与重试 ----
    const switchCity = async (city: (typeof CHINA_CITIES)[number]) => {
      if (selectedCity.value.name === city.name) return
      selectedCity.value = city
      await loadWeather(city.latitude, city.longitude, true)
    }

    const retry = () => {
      loadWeather(selectedCity.value.latitude, selectedCity.value.longitude)
    }

    const getHourlyForDate = (date: string): HourlyWeather[] => {
      if (!weatherData.value) return []
      return weatherData.value.hourly.filter((hour) => hour.time.startsWith(date)).slice(0, 6)
    }

    const handleToggleDay = (date: string) => {
      expandedDate.value = expandedDate.value === date ? null : date
    }

    // ---- 跳转单日天气详情 ----
    const goToDetail = (date: string) => {
      router.push({
        path: '/weather/detail',
        query: {
          date,
          city: selectedCity.value.name,
          lat: String(selectedCity.value.latitude),
          lng: String(selectedCity.value.longitude)
        }
      })
    }

    onMounted(async () => {
      const initialCity = await resolveInitialCity()
      selectedCity.value = initialCity
      loadWeather(initialCity.latitude, initialCity.longitude)
    })

    watch(
      () => expandedDate.value,
      () => {
        observeElements()
      }
    )

    // ---- 渲染区块：首屏、城市切换、加载/错误态、每日天气卡片 ----
    return () => (
      <div class="weather-page">
        <LandingHeader />
        <div class="weather-page__shell">
          <WeatherHero
            cityName={selectedCity.value.name}
            today={todayWeather.value}
            timezone={weatherData.value?.location.timezone || ''}
          />

          <section class="weather-page__toolbar">
            <div class="weather-page__toolbar-copy" data-animate="fade-up" data-animate-delay="100">
              <h2 class="weather-page__section-title">{t("weather.trendTitle")}</h2>
              <p class="weather-page__section-subtitle">
                {t("weather.trendHint")}
              </p>
            </div>
            <CitySwitcher
              cities={CHINA_CITIES}
              activeCityName={selectedCity.value.name}
              onSelect={switchCity}
            />
          </section>

          {loading.value ? (
            <section class="weather-page__loading-state">
              <div class="weather-page__loading-hero" />
              <div class="weather-page__loading-list">
                <div class="weather-page__loading-card" />
                <div class="weather-page__loading-card" />
                <div class="weather-page__loading-card" />
              </div>
            </section>
          ) : null}

          {!loading.value && error.value ? (
            <section class="weather-page__error-state">
              <Empty description={error.value}>
                <Button type="primary" onClick={retry}>
                  {t("weather.reload")}
                </Button>
              </Empty>
            </section>
          ) : null}

          {!loading.value && !error.value && weatherData.value ? (
            <section class={['weather-page__days', isSwitchingCity.value ? 'is-switching' : '']}>
              {weatherData.value.daily.map((day, index) => (
                <WeatherDayCard
                  key={day.date}
                  day={day}
                  index={index}
                  expanded={expandedDate.value === day.date}
                  previewHours={getHourlyForDate(day.date)}
                  onToggle={() => handleToggleDay(day.date)}
                  onDetail={() => goToDetail(day.date)}
                />
              ))}
            </section>
          ) : null}
        </div>
      </div>
    )
  }
})

export const routeMeta: RouteMeta = {
  title: '实时天气预报',
  description: '查看全国各大城市实时天气预报、温度、风力、空气质量等信息，提供精准的天气服务。',
  keywords: ['天气预报', '实时天气', '温度', '空气质量'],
  icon: 'trend-two',
  order: 50,
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}
