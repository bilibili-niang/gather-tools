import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { parseUserAgent } from '../utils/uaParser'

export const routeMeta: RouteMeta = {
  title: '浏览器版本信息查询',
  description: '解析 User-Agent：浏览器、渲染引擎、操作系统与设备类型。',
  keywords: ['user-agent', 'ua', '浏览器', '解析'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** UA 解析（W4），内核见 utils/uaParser.ts（手写规则，覆盖主流浏览器） */
export default defineComponent({
  name: 'ToolsUserAgentParser',
  setup() {
    const { t } = useI18n()
    const ua = ref(navigator.userAgent)

    const info = computed(() => parseUserAgent(ua.value))

    const rows = computed(() => [
      { label: t('tools.ui.uaBrowser'), value: `${info.value.browser} ${info.value.browserVersion}` },
      { label: t('tools.ui.uaEngine'), value: `${info.value.engine} ${info.value.engineVersion}`.trim() },
      { label: t('tools.ui.uaOS'), value: `${info.value.os} ${info.value.osVersion}`.trim() },
      { label: t('tools.ui.uaDeviceType'), value: info.value.deviceType },
      { label: t('tools.ui.uaDeviceModel'), value: info.value.deviceModel || '—' }
    ])

    return () => (
      <ToolPageShell title={t('tools.item.user-agent-parser.title')} description={t('tools.item.user-agent-parser.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__result-row">
            <Input
              value={ua.value}
              onChange={(e: { target: { value: string } }) => (ua.value = e.target.value)}
            />
            <Button onClick={() => (ua.value = navigator.userAgent)}>{t('tools.ui.uaCurrent')}</Button>
          </div>
          <div class="tool-plain__divider" />
          <div class="unit-pane__grid">
            {rows.value.map((row) => (
              <div key={row.label} class="unit-pane__row-static">
                <span class="unit-pane__row-name">{row.label}</span>
                <span class="unit-pane__row-value">{row.value}</span>
              </div>
            ))}
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
