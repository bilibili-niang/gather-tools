/**
 * 单日天气趋势卡片
 * 上游使用：views/weather/index.tsx
 * 职责：展示某日天气概况、温差与展开/收起操作，展开后挂载分时预览
 * 子组件：HourlyPreview
 * Props：day、expanded、previewHours、index、onToggle、onDetail
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import { Button } from '@pkg/ui'
import WeatherIcon from '@/components/weather/WeatherIcon'
import { formatDateChinese, type DailyWeather, type HourlyWeather } from '@/utils/weatherApi'
import HourlyPreview from '../HourlyPreview'
import './index.scss'

export default defineComponent({
  name: 'WeatherDayCard',
  props: {
    day: {
      type: Object as () => DailyWeather,
      required: true
    },
    expanded: {
      type: Boolean,
      default: false
    },
    previewHours: {
      type: Array as () => HourlyWeather[],
      default: () => []
    },
    index: {
      type: Number,
      default: 0
    },
    onToggle: {
      type: Function as unknown as () => () => void,
      required: true
    },
    onDetail: {
      type: Function as unknown as () => () => void,
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n();
    return () => (
      <article
        class={[
          'weather-day-card',
          props.expanded ? 'weather-day-card--expanded' : ''
        ]}
        onClick={() => props.onToggle()}
      >
        <div class="weather-day-card__surface">
          <div class="weather-day-card__date-block">
            <div class="weather-day-card__date">{formatDateChinese(props.day.date)}</div>
            <div class="weather-day-card__label">{t("weather.dayInTrend")}</div>
          </div>

          <div class="weather-day-card__visual">
            <div class="weather-day-card__icon-shell">
              <WeatherIcon type={props.day.icon} size={44} />
            </div>
            <div class="weather-day-card__desc-group">
              <div class="weather-day-card__desc">{props.day.description}</div>
              <div class="weather-day-card__temp-range">
                <span class="weather-day-card__temp-main">{props.day.temperatureMax}°</span>
                <span class="weather-day-card__temp-sub">/{props.day.temperatureMin}°</span>
              </div>
            </div>
          </div>

          <div class="weather-day-card__summary">
            <div class="weather-day-card__summary-item">
              <span class="weather-day-card__summary-label">{t("weather.feelRhythm")}</span>
              <strong class="weather-day-card__summary-value">
                {props.day.temperatureMax - props.day.temperatureMin > 8 ? '昼夜温差明显' : '温差平稳'}
              </strong>
            </div>
          </div>

          <div class="weather-day-card__actions">
            <button
              type="button"
              class="weather-day-card__ghost-button"
              onClick={(event) => {
                event.stopPropagation()
                props.onToggle()
              }}
            >
              {props.expanded ? '收起预览' : '展开预览'}
            </button>
            <Button
              type="primary"
              class="weather-day-card__detail-button"
              onClick={(event: MouseEvent) => {
                event.stopPropagation()
                props.onDetail()
              }}
            >
              {t("weather.viewDetail")}
            </Button>
          </div>
        </div>

        {props.expanded ? <HourlyPreview hours={props.previewHours} /> : null}
      </article>
    )
  }
})
