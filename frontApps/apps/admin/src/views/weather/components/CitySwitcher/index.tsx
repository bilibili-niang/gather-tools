/**
 * 城市切换按钮组
 * 上游使用：views/weather/index.tsx
 * 职责：渲染可选城市标签，并回传当前选中城市
 * Props：cities、activeCityName、onSelect
 */
import { defineComponent } from 'vue'
import { Button } from '@pkg/ui'
import './index.scss'

export interface WeatherCityItem {
  name: string
  latitude: number
  longitude: number
}

export default defineComponent({
  name: 'CitySwitcher',
  props: {
    cities: {
      type: Array as () => WeatherCityItem[],
      required: true
    },
    activeCityName: {
      type: String,
      required: true
    },
    onSelect: {
      type: Function as unknown as () => (city: WeatherCityItem) => void,
      required: true
    }
  },
  setup(props) {
    return () => (
      <div class="weather-city-switcher" data-animate="fade-up" data-animate-delay="200">
        <div class="weather-city-switcher__track">
          {props.cities.map((city, index) => (
            <button
              key={city.name}
              type="button"
              class={[
                'weather-city-switcher__chip',
                props.activeCityName === city.name ? 'weather-city-switcher__chip--active' : ''
              ]}
              style={{ '--stagger-delay': `${Math.min(index, 7) * 30}ms` }}
              onClick={() => props.onSelect(city)}
            >
              <span class="weather-city-switcher__chip-text">{city.name}</span>
            </button>
          ))}
        </div>
      </div>
    )
  }
})
