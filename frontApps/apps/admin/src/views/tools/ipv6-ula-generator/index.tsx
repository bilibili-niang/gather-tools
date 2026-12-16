import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { macToIpv6Ula } from '../utils/ipMath'

export const routeMeta: RouteMeta = {
  title: 'IPv6 私有地址生成器',
  description: '由 MAC 地址生成 EUI-64 接口标识与 fd00::/8 IPv6 ULA 私有地址。',
  keywords: ['ipv6', 'ula', 'eui-64', '私有地址'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** IPv6 ULA 生成器（W2），内核见 utils/ipMath.ts */
export default defineComponent({
  name: 'ToolsIpv6UlaGenerator',
  setup() {
    const { t } = useI18n()
    const mac = ref('00:11:22:33:44:55')

    const result = computed(() => {
      try {
        return { ok: true as const, data: macToIpv6Ula(mac.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const rows = computed(() => {
      if (!result.value.ok) return []
      const d = result.value.data
      return [
        { label: t('tools.ui.ulaAddress'), value: d.ula },
        { label: t('tools.ui.ulaInterfaceId'), value: d.interfaceId },
        { label: t('tools.ui.ulaRouteBlock'), value: d.routeBlock }
      ]
    })

    return () => (
      <ToolPageShell title={t('tools.item.ipv6-ula-generator.title')} description={t('tools.item.ipv6-ula-generator.desc')}>
        <div class="tool-plain__panel">
          <Input
            value={mac.value}
            placeholder={t('tools.ui.macLookupPlaceholder')}
            onChange={(e: { target: { value: string } }) => (mac.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value.ok && mac.value.trim() ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <div class="unit-pane__grid">
              {rows.value.map((row) => (
                <button
                  key={row.label}
                  class="unit-pane__row"
                  onClick={() => copyText(row.value, t('tools.ui.copiedLabel', { label: row.label }))}
                >
                  <span class="unit-pane__row-name">{row.label}</span>
                  <span class="unit-pane__row-value">{row.value}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
