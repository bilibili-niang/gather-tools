import { defineComponent, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '设备信息',
  description: '浏览器、屏幕、系统与语言环境信息自动一览，点击复制。',
  keywords: ['设备信息', '浏览器', '屏幕', '分辨率', 'user agent'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface InfoRow { label: string; value: string }

/** 设备信息（W4）：navigator/screen 自动采集 */
export default defineComponent({
  name: 'ToolsDeviceInformation',
  setup() {
    const { t } = useI18n()
    const rows = computed<InfoRow[]>(() => {
      const nav = navigator
      const screenInfo = window.screen
      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const cores = nav.hardwareConcurrency
      const memory = (nav as Navigator & { deviceMemory?: number }).deviceMemory
      return [
        { label: 'User Agent', value: nav.userAgent },
        { label: t('tools.ui.devPlatform'), value: nav.platform || '—' },
        { label: t('tools.ui.devLanguage'), value: nav.language + (nav.languages?.length ? `（${nav.languages.join(', ')}）` : '') },
        { label: t('tools.ui.devScreenResolution'), value: `${screenInfo.width} × ${screenInfo.height}` },
        { label: t('tools.ui.devAvailableScreen'), value: `${screenInfo.availWidth} × ${screenInfo.availHeight}` },
        { label: t('tools.ui.devColorDepth'), value: `${screenInfo.colorDepth} 位` },
        { label: t('tools.ui.devPixelRatio'), value: String(window.devicePixelRatio) },
        { label: t('tools.ui.devViewport'), value: `${window.innerWidth} × ${window.innerHeight}` },
        { label: t('tools.ui.devCpuCores'), value: cores ? String(cores) : '—' },
        { label: t('tools.ui.devMemory'), value: memory ? `${memory} GB` : '—' },
        { label: t('tools.ui.devTimezone'), value: `${timezone}（UTC${-new Date().getTimezoneOffset() / 60 >= 0 ? '+' : ''}${-new Date().getTimezoneOffset() / 60}）` },
        { label: t('tools.ui.devTouch'), value: 'ontouchstart' in window ? t('tools.ui.devTouchYes') : t('tools.ui.devTouchNo') },
        { label: t('tools.ui.devCookie'), value: nav.cookieEnabled ? t('tools.ui.devYes') : t('tools.ui.devNo') },
        { label: t('tools.ui.devOnline'), value: nav.onLine ? t('tools.ui.devOnlineYes') : t('tools.ui.devOnlineNo') },
        { label: t('tools.ui.devDnt'), value: nav.doNotTrack === '1' ? t('tools.ui.devDntOn') : t('tools.ui.devDntOff') }
      ]
    })

    const copyAll = () => {
      copyText(rows.value.map((r) => `${r.label}: ${r.value}`).join('\n'), t('tools.ui.copiedDeviceInfo'))
    }

    return () => (
      <ToolPageShell title={t('tools.item.device-information.title')} description={t('tools.item.device-information.desc')}>
        <div class="tool-plain__panel">
          <div class="unit-pane__grid">
            {rows.value.map((row) => (
              <button
                key={row.label}
                class="unit-pane__row unit-pane__row--wide"
                onClick={() => copyText(row.value, `已复制${row.label}`)}
              >
                <span class="unit-pane__row-name">{row.label}</span>
                <span class="unit-pane__row-value">{row.value}</span>
              </button>
            ))}
          </div>
          <div class="tool-plain__divider" />
          <button class="jwt-pane__copy" onClick={copyAll}>{t('tools.ui.copyAll')}</button>
        </div>
      </ToolPageShell>
    )
  }
})
