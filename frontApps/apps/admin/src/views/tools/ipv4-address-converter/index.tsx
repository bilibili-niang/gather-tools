import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { ipv4ToFormats } from '../utils/ipMath'

export const routeMeta: RouteMeta = {
  title: 'IP 地址格式转换',
  description: 'IPv4 转十进制、十六进制、二进制与 IPv6 映射地址（含短格式）。',
  keywords: ['ip', '格式转换', '十进制', '十六进制', 'ipv6 映射'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** IP 地址格式转换器（W2），内核见 utils/ipMath.ts */
export default defineComponent({
  name: 'ToolsIpv4AddressConverter',
  setup() {
    const { t } = useI18n()
    const input = ref('192.168.1.1')

    const result = computed(() => {
      try {
        return { ok: true as const, data: ipv4ToFormats(input.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const rows = computed(() => {
      if (!result.value.ok) return []
      const f = result.value.data
      return [
        { label: t('tools.ui.ipFormatDotted'), value: input.value.trim() },
        { label: t('tools.ui.ipFormatDecimal'), value: f.decimal },
        { label: t('tools.ui.ipFormatHex'), value: f.hexadecimal },
        { label: t('tools.ui.ipFormatBinary'), value: f.binary },
        { label: t('tools.ui.ipFormatIpv6Full'), value: f.ipv6Mapped },
        { label: t('tools.ui.ipFormatIpv6Short'), value: f.ipv6Short }
      ]
    })

    return () => (
      <ToolPageShell title={t('tools.item.ipv4-address-converter.title')} description={t('tools.item.ipv4-address-converter.desc')}>
        <div class="tool-plain__panel">
          <Input
            value={input.value}
            placeholder={t('tools.ui.ipv4Placeholder')}
            onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value.ok && input.value.trim() ? (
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
