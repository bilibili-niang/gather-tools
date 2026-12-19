/**
 * 分时天气预览面板
 * 上游使用：views/weather/components/WeatherDayCard/index.tsx
 * 职责：展示指定日期前若干小时的天气图标、温度与降水概率
 * Props：hours
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import WeatherIcon from '@/components/weather/WeatherIcon'
import { formatHourlyTime, getWeatherInfo, type HourlyWeather } from '@/utils/weatherApi'
import './index.scss'

export default defineComponent({
  name: 'HourlyPreview',
  props: {
    hours: {
      type: Array as () => HourlyWeather[],
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n();
    return () => (
      <div class="hourly-preview-panel">
        <div class="hourly-preview-panel__header">
          <span class="hourly-preview-panel__title">{t("weather.hourlyTitle")}</span>
          <span class="hourly-preview-panel__hint">{t("weather.hourlyHint")}</span>
        </div>
        <div class="hourly-preview-panel__list">
          {props.hours.map((hour) => {
            const weatherInfo = getWeatherInfo(hour.weatherCode)
            return (
              <div key={hour.time} class="hourly-preview-panel__item">
                <span class="hourly-preview-panel__time">{formatHourlyTime(hour.time)}</span>
                <WeatherIcon type={weatherInfo.icon} size={18} animated={false} />
                <span class="hourly-preview-panel__temp">{hour.temperature}°</span>
                <span class="hourly-preview-panel__extra">{t("weather.precip", { p: hour.precipitationProbability })}</span>
              </div>
            )
          })}
        </div>
      </div>
    )
  }
})
