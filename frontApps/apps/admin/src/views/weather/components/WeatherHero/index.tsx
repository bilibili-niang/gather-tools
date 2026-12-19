/**
 * 天气首屏主视觉
 * 上游使用：views/weather/index.tsx
 * 职责：展示城市、当日天气描述、温度概览与对应天气场景动画
 * 子组件：LottieScene
 * Props：cityName、today、timezone
 */
import { computed, defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import WeatherIcon from '@/components/weather/WeatherIcon'
import { formatDateChinese, getWeatherScene, type DailyWeather, type WeatherScene } from '@/utils/weatherApi'
import LottieScene from './LottieScene'
import './index.scss'

export default defineComponent({
  name: 'WeatherHero',
  props: {
    cityName: {
      type: String,
      required: true
    },
    today: {
      type: Object as () => DailyWeather | null,
      default: null
    },
    timezone: {
      type: String,
      default: ''
    }
  },
  setup(props) {
    const { t } = useI18n();
    const titleText = computed(() => {
      if (!props.today) return '未来 7 天城市天气趋势'
      return `${props.cityName} · ${props.today.description}`
    })

    // 统一场景映射：唯一来源 getWeatherScene(weatherCode)（场景 + 强度），
    // Lottie 场景与 CSS 粒子场景均由它推导，避免两套映射各自漂移
    const weatherScene = computed<WeatherScene>(() => {
      if (props.today) {
        return getWeatherScene(props.today.weatherCode)
      }
      return { scene: 'partly-cloudy', intensity: 'light' }
    })

    // WeatherSceneType → CSS 粒子场景类名（weather-hero--xxx，scss 变量覆写沿用）
    const cssScene = computed(() => {
      const { scene } = weatherScene.value
      if (scene === 'rain') return 'rain'
      if (scene === 'snow') return 'snow'
      if (scene === 'thunderstorm') return 'thunder'
      if (scene === 'sun') return 'sun'
      return 'cloud'
    })

    const renderScene = () => {
      if (cssScene.value === 'rain') {
        return (
          <div class="weather-hero__scene weather-hero__scene--rain" aria-hidden="true">
            {Array.from({ length: 18 }).map((_, index) => (
              <span key={`rain-${index}`} class="weather-hero__rain-drop" style={{ '--left': `${(index * 6) % 100}%`, '--delay': `${index * 0.12}s` }} />
            ))}
          </div>
        )
      }
      if (cssScene.value === 'snow') {
        return (
          <div class="weather-hero__scene weather-hero__scene--snow" aria-hidden="true">
            {Array.from({ length: 14 }).map((_, index) => (
              <span key={`snow-${index}`} class="weather-hero__snow-dot" style={{ '--left': `${(index * 7) % 100}%`, '--delay': `${index * 0.16}s` }} />
            ))}
          </div>
        )
      }
      if (cssScene.value === 'thunder') {
        return (
          <div class="weather-hero__scene weather-hero__scene--thunder" aria-hidden="true">
            <span class="weather-hero__lightning weather-hero__lightning--one" />
            <span class="weather-hero__lightning weather-hero__lightning--two" />
          </div>
        )
      }
      if (cssScene.value === 'sun') {
        return (
          <div class="weather-hero__scene weather-hero__scene--sun" aria-hidden="true">
            <span class="weather-hero__sun-orb" />
            <span class="weather-hero__sun-halo" />
          </div>
        )
      }
      return (
        <div class="weather-hero__scene weather-hero__scene--cloud" aria-hidden="true">
          <span class="weather-hero__cloud weather-hero__cloud--one" />
          <span class="weather-hero__cloud weather-hero__cloud--two" />
        </div>
      )
    }

    return () => (
      <section class={["weather-hero", `weather-hero--${cssScene.value}`]}>
        {renderScene()}
        <div class="weather-hero__backdrop" />
        <div class="weather-hero__content">
          <div class="weather-hero__copy" data-animate="fade-left" data-animate-delay="100">
            <div class="weather-hero__eyebrow">WEATHER FLOW</div>
            <h1 class="weather-hero__title">{titleText.value}</h1>
            <p class="weather-hero__subtitle">
              {props.today
                ? `${formatDateChinese(props.today.date)} · 最高 ${props.today.temperatureMax}° · 最低 ${props.today.temperatureMin}°`
                : '以更顺滑的节奏查看城市天气与分时变化'}
            </p>
            <div class="weather-hero__meta">
              <span class="weather-hero__meta-pill">{t("weather.pillCoverage")}</span>
              <span class="weather-hero__meta-pill">{t("weather.pillForecast")}</span>
              {props.timezone ? <span class="weather-hero__meta-pill">{props.timezone}</span> : null}
            </div>
          </div>
          <div class="weather-hero__visual" data-animate="fade-right" data-animate-delay="200">
            <LottieScene
              scene={weatherScene.value.scene}
              intensity={weatherScene.value.intensity}
            />
            <div class="weather-hero__visual-text">
              <div class="weather-hero__visual-icon">
                <WeatherIcon type={props.today?.icon || 'partly-cloudy'} size={48} />
              </div>
              <div class="weather-hero__visual-temp">
                {props.today ? `${Math.round((props.today.temperatureMax + props.today.temperatureMin) / 2)}°` : '--'}
              </div>
              <div class="weather-hero__visual-desc">{props.today?.description || '等待天气数据'}</div>
            </div>
          </div>
        </div>
      </section>
    )
  }
})
