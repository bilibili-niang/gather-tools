import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { rangeToCidrs } from '../utils/ipMath'

export const routeMeta: RouteMeta = {
  title: 'IP 地址范围展开',
  description: '输入起止 IPv4 地址，展开为最简 CIDR 网段列表。',
  keywords: ['ip', '范围展开', 'cidr', '网段'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** IP 地址范围展开（W2），内核见 utils/ipMath.ts */
export default defineComponent({
  name: 'ToolsIpv4RangeExpander',
  setup() {
    const { t } = useI18n()
    const start = ref('192.168.0.0')
    const end = ref('192.168.0.255')

    const result = computed(() => {
      try {
        return { ok: true as const, ...rangeToCidrs(start.value, end.value) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    const joined = computed(() => (result.value.ok ? result.value.cidrs.join('\n') : ''))

    return () => (
      <ToolPageShell title={t('tools.item.ipv4-range-expander.title')} description={t('tools.item.ipv4-range-expander.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.ipStartAddr')}</span>
              <Input
                value={start.value}
                placeholder={t('tools.ui.ipStartPlaceholder')}
                onChange={(e: { target: { value: string } }) => (start.value = e.target.value)}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.ipEndAddr')}</span>
              <Input
                value={end.value}
                placeholder={t('tools.ui.ipEndPlaceholder')}
                onChange={(e: { target: { value: string } }) => (end.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {!result.value.ok && (start.value.trim() || end.value.trim()) ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : result.value.ok ? (
            <div class="tool-plain__result">
              <span class="tool-plain__label">
                {t('tools.ui.ipRangeSummary', { count: result.value.cidrs.length, total: result.value.total.toLocaleString('zh-CN') })}
              </span>
              <div class="tool-plain__result-row">
                <Input type="textarea" value={joined.value} readonly autoSize={{ minRows: 3, maxRows: 14 }} />
                <Button type="primary" onClick={() => copyText(joined.value, t('tools.ui.copiedAllNetworks'))}>
                  {t('tools.ui.copyAll')}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
