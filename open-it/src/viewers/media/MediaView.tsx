/**
 * 媒体查看器（功能矩阵 media 族，PRD §3.3 v1.5 尾项）：原生 <video>/<audio> + asset 协议直读
 * 零新增 IPC 命令：与 ImageView 同款 convertFileSrc 通路，WebView2 原生流式播放（GB 级不占内存）
 * 快捷键：useShortcuts 按 activeTab.kind==='media' 分发 'openit/media-key'（空格/←→/↑↓/M），本组件消费
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch, type PropType } from 'vue'
import { convertFileSrc } from '@tauri-apps/api/core'
import ViewerToolbar from '@/app/ViewerToolbar/ViewerToolbar'
import type { ViewerAction } from '@/app/ViewerToolbar/ViewerToolbar'
import type { Tab } from '@/stores/tabs'
import './MediaView.scss'

export default defineComponent({
  name: 'MediaView',
  props: { tab: { type: Object as PropType<Tab>, required: true } },
  setup(props) {
    const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac'])
    const isAudio = computed(() => AUDIO_EXTS.has(props.tab.path.split('.').pop()?.toLowerCase() ?? ''))

    const mediaEl = ref<HTMLMediaElement | null>(null)
    const error = ref<string | null>(null)
    const loaded = ref(false)

    const RATES = [0.5, 1, 1.5, 2] as const
    const rateIndex = ref(1)
    const looping = ref(false)

    function src(): string {
      return convertFileSrc(props.tab.path)
    }

    function onLoaded(): void {
      loaded.value = true
    }

    function onError(): void {
      // 容器认识但编码 WebView2 解不了（HEVC 等）或文件损坏：明确归因 + 引导系统播放器兜底
      error.value = '该格式 WebView 无法解码（常见于 HEVC 编码）或文件损坏'
    }

    function togglePlay(): void {
      const el = mediaEl.value
      if (!el) return
      if (el.paused) void el.play().catch(() => {})
      else el.pause()
    }

    function seekBy(sec: number): void {
      const el = mediaEl.value
      if (el) el.currentTime = Math.min(Math.max(el.currentTime + sec, 0), el.duration || 0)
    }

    function volumeBy(delta: number): void {
      const el = mediaEl.value
      if (el) el.volume = Math.min(1, Math.max(0, el.volume + delta))
    }

    function toggleMute(): void {
      const el = mediaEl.value
      if (el) el.muted = !el.muted
    }

    function cycleRate(): void {
      const el = mediaEl.value
      rateIndex.value = (rateIndex.value + 1) % RATES.length
      if (el) el.playbackRate = RATES[rateIndex.value]
    }

    function toggleLoop(): void {
      const el = mediaEl.value
      looping.value = !looping.value
      if (el) el.loop = looping.value
    }

    function toolbarActions(): ViewerAction[] {
      return [
        { id: 'rate', label: `${RATES[rateIndex.value]}x`, title: '倍速（循环切换）', onClick: cycleRate },
        { id: 'loop', label: '循环', title: '单曲/单文件循环', active: looping.value, onClick: toggleLoop },
      ]
    }

    function onMediaKey(e: Event): void {
      const key = (e as CustomEvent<string>).detail
      if (key === 'space') togglePlay()
      else if (key === 'left') seekBy(-5)
      else if (key === 'right') seekBy(5)
      else if (key === 'up') volumeBy(0.1)
      else if (key === 'down') volumeBy(-0.1)
      else if (key === 'm') toggleMute()
    }

    // 错误态重定向：损坏/解不了的文件引导用系统程序打开（PRD 万能兜底，plugin-opener）
    async function openWithSystem(): Promise<void> {
      const { open } = await import('@tauri-apps/plugin-opener')
      await open(props.tab.path)
    }

    onMounted(() => {
      window.addEventListener('openit/media-key', onMediaKey)
    })
    onBeforeUnmount(() => {
      window.removeEventListener('openit/media-key', onMediaKey)
      // 停播 + 释放资源：关标签后不允许出声残留（验收标准 3）
      const el = mediaEl.value
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
    })

    // 切换标签复用组件实例时重置（会话竞态 watch 对齐 TextView/Word/Xmind/Csv 先例）
    watch(
      () => props.tab.path,
      () => {
        error.value = null
        loaded.value = false
        rateIndex.value = 1
        looping.value = false
      },
    )

    return () => {
      const mediaProps = {
        controls: true,
        loop: looping.value,
        src: src(),
        onLoadeddata: onLoaded,
        onError,
      }
      return (
        <div class="media-view">
          <ViewerToolbar actions={toolbarActions()} />
          {error.value && (
            <p class="media-error">
              {error.value}
              <button class="media-open-system" onClick={() => void openWithSystem()}>
                用系统程序打开
              </button>
            </p>
          )}
          <div class={{ 'media-stage': true, 'is-audio': isAudio.value }}>
            {isAudio.value ? <audio ref={mediaEl} {...mediaProps} /> : <video ref={mediaEl} {...mediaProps} />}
          </div>
          {isAudio.value && !error.value && <p class="media-audio-name">{props.tab.name}</p>}
        </div>
      )
    }
  },
})
