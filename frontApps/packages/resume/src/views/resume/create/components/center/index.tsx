import './index.scss'
import { defineComponent, computed, ref, watch, onMounted } from 'vue'
import { useResumeStore } from '@pkg/resume'
import Render from '../render'

const ZOOM_MIN = 0.3
const ZOOM_MAX = 2

export default defineComponent({
  setup() {
    const store = useResumeStore()
    const zoom = computed(() => store.themeConfig.canvasZoom)
    // 缩放走 CSS 变量注入 (模板零行内样式, 2026-11-12 行内样式治理)
    const wrapperRef = ref<HTMLElement | null>(null)
    const applyZoom = () => {
      wrapperRef.value?.style.setProperty('--resume-zoom', String(zoom.value))
    }
    watch(zoom, applyZoom)
    onMounted(applyZoom)
    const setZoom = (v: number) => {
      store.updateTheme({ canvasZoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(v * 100) / 100)) })
    }
    const onZoomInput = (e: Event) => {
      const parsed = parseFloat((e.target as HTMLInputElement).value)
      if (!Number.isNaN(parsed)) setZoom(parsed)
    }

    const onDragOver = (e: DragEvent) => { e.preventDefault() }
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      const type = e.dataTransfer?.getData('text/plain') || '';
      if (!type) return

      if (type === 'basic-info' || type === 'summary') {
        store.setActiveModule('profile', type === 'summary' ? 'summary' : 'profile')
      } else if (type === 'style') {
        store.setActiveModule('style', 'style')
      } else if (type === 'education') {
        const newId = store.addListItem('educations', { school: 'New School' })
        store.setActiveModule(newId, 'education')
      } else if (type === 'work') {
        const newId = store.addListItem('experiences', { company: 'New Company' })
        store.setActiveModule(newId, 'work')
      } else if (type === 'project') {
        const newId = store.addListItem('projects', { name: 'New Project' })
        store.setActiveModule(newId, 'project')
      } else if (type === 'skills') {
        store.setActiveModule('skills', 'skills')
      }
    }

    const onBackgroundClick = () => {
      store.setActiveModule(null, null)
    }

    return () => (
      <div
        class="resume-center"
        onDragover={onDragOver}
        onDrop={onDrop}
        onClick={onBackgroundClick}
      >
        <div class="a4-canvas-wrapper" ref={(el) => (wrapperRef.value = el as HTMLElement)}>
          <Render />
        </div>
        <div class="canvas-zoom-slider" onClick={(e) => e.stopPropagation()}>
          <button type="button" class="canvas-zoom-slider__btn" title="缩小" onClick={() => setZoom(zoom.value - 0.1)}>−</button>
          <input
            type="range"
            min={ZOOM_MIN}
            max={ZOOM_MAX}
            step="0.05"
            value={zoom.value}
            onInput={onZoomInput}
            class="canvas-zoom-slider__input"
            title="调整画布缩放"
          />
          <span class="canvas-zoom-slider__label">{Math.round(zoom.value * 100)}%</span>
          <button type="button" class="canvas-zoom-slider__btn" title="放大" onClick={() => setZoom(zoom.value + 0.1)}>+</button>
        </div>
      </div>
    )
  }
})
