import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import './index.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '计时器',
  description: '秒表计时：开始/暂停/重置，毫秒级显示，计次复制。',
  keywords: ['秒表', '计时器', '计时', 'stopwatch'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const formatTime = (ms: number): string => {
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.floor((ms % 60000) / 1000)
  const millis = Math.floor(ms % 1000)
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}

/** 秒表（W4）：性能时间戳计时（不受系统时间调整影响） */
export default defineComponent({
  name: 'ToolsChronometer',
  setup() {
    const { t } = useI18n()
    // ---- 计时状态：已用时/运行态/计次列表 + 计时器句柄 ----
    const elapsed = ref(0)
    const running = ref(false)
    const laps = ref<string[]>([])
    let startAt = 0
    let timer = 0

    // ---- 计时交互：计时循环 + 启停/计次/重置 ----
    const tick = () => {
      elapsed.value = performance.now() - startAt
    }

    const toggle = () => {
      if (running.value) {
        window.clearInterval(timer)
        running.value = false
      } else {
        startAt = performance.now() - elapsed.value
        timer = window.setInterval(tick, 31)
        running.value = true
      }
    }

    const lap = () => {
      if (elapsed.value > 0) laps.value = [formatTime(elapsed.value), ...laps.value]
    }

    const reset = () => {
      window.clearInterval(timer)
      running.value = false
      elapsed.value = 0
      laps.value = []
    }

    onBeforeUnmount(() => window.clearInterval(timer))

    return () => (
      <ToolPageShell title={t('tools.item.chronometer.title')} description={t('tools.item.chronometer.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__big-number chrono-pane__time">{formatTime(elapsed.value)}</span>
          <div class="tool-plain__divider" />
          <div class="tool-plain__controls">
            <Button type="primary" onClick={toggle}>{running.value ? t('tools.ui.chronoPause') : elapsed.value > 0 ? t('tools.ui.chronoResume') : t('tools.ui.chronoStart')}</Button>
            <Button onClick={lap} disabled={elapsed.value === 0}>{t('tools.ui.chronoLap')}</Button>
            <Button onClick={reset} disabled={elapsed.value === 0}>{t('tools.ui.chronoReset')}</Button>
            <Button disabled={elapsed.value === 0} onClick={() => copyText(formatTime(elapsed.value), t('tools.ui.copiedChrono'))}>
              {t('tools.ui.chronoCopyCurrent')}
            </Button>
          </div>
          {laps.value.length ? (
            <>
              <div class="tool-plain__divider" />
              <span class="tool-plain__label">{t('tools.ui.chronoLaps')}</span>
              <div class="unit-pane__grid">
                {laps.value.map((lapTime, i) => (
                  <div key={`${lapTime}-${i}`} class="unit-pane__row-static">
                    <span class="unit-pane__row-name">{t('tools.ui.chronoLapNo', { n: laps.value.length - i })}</span>
                    <span class="unit-pane__row-value">{lapTime}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
