import { defineComponent, computed } from 'vue'
import './index.scss'

interface WeatherIconProps {
  type: string
  size?: number
  animated?: boolean
}

/** 天气图标 SVG 路径 */
const iconPaths: Record<string, { svg: string; color: string }> = {
  sunny: {
    svg: `<circle cx="12" cy="12" r="4" fill="currentColor"/>
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    color: '#f59e0b'
  },
  'partly-cloudy': {
    svg: `<path d="M12 2a4 4 0 0 1 4 4c0 .34-.07.67-.18.98A3.5 3.5 0 1 1 17.5 12H5a3 3 0 0 1 0-6h.01A4 4 0 0 1 12 2z" fill="currentColor"/>`,
    color: '#60a5fa'
  },
  cloudy: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>`,
    color: '#94a3b8'
  },
  overcast: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>`,
    color: '#64748b'
  },
  foggy: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M7 14h10M5 17h14M9 11h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    color: '#9ca3af'
  },
  drizzle: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M8 21l-1 2M12 21l-1 2M16 21l-1 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    color: '#60a5fa'
  },
  rainy: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M8 21l-2 3M12 21l-2 3M16 21l-2 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    color: '#3b82f6'
  },
  'freezing-rain': {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M8 21l-1 2M12 21l-1 2M16 21l-1 2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
          <path d="M9 17l-1 2M15 17l-1 2" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-dasharray="2 2"/>`,
    color: '#60a5fa'
  },
  snowy: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M8 21v1M12 21v1M16 21v1M10 23v1M14 23v1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
    color: '#e0e7ff'
  },
  thunderstorm: {
    svg: `<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" fill="currentColor"/>
          <path d="M13 16l-2 4h4l-2 4" stroke="#fbbf24" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
    color: '#475569'
  },
  unknown: {
    svg: `<circle cx="12" cy="12" r="9" fill="currentColor"/>
          <path d="M12 8v4M12 16h.01" stroke="white" stroke-width="2" stroke-linecap="round"/>`,
    color: '#94a3b8'
  }
}

export default defineComponent({
  name: 'WeatherIcon',
  props: {
    type: {
      type: String,
      required: true,
      validator: (value: string) => value in iconPaths
    },
    size: {
      type: Number,
      default: 24
    },
    animated: {
      type: Boolean,
      default: true
    }
  },
  setup(props) {
    const iconConfig = computed(() => iconPaths[props.type] || iconPaths.unknown)

    const iconStyle = computed(() => ({
      width: `${props.size}px`,
      height: `${props.size}px`,
      color: iconConfig.value.color
    }))

    // iconPaths 存的是图形片段,必须包一层 <svg> 才能作为 SVG 命名空间元素渲染
    const iconSvg = computed(
      () =>
        `<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">${iconConfig.value.svg}</svg>`
    )

    return () => (
      <span
        class={`weather-icon weather-icon--${props.type} ${props.animated ? 'weather-icon--animated' : ''}`}
        style={iconStyle.value}
        innerHTML={iconSvg.value}
      />
    )
  }
})
