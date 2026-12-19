import { defineComponent, computed, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { calculateSubnet, formatIpv4, parseCidrNotation, parseIpv4 } from '../utils/ipMath'

export const routeMeta: RouteMeta = {
  title: 'IP 子网计算器',
  description: 'IPv4/CIDR 子网全参数计算：网络地址、广播地址、可用主机范围，支持上一块/下一块翻块。',
  keywords: ['子网计算', 'cidr', '掩码', '广播地址', '网段'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * IP 子网计算器（W2）：输入 a.b.c.d/n → 子网参数一览 + 相邻块翻页。
 * 内核见 utils/ipMath.ts。
 */
export default defineComponent({
  name: 'ToolsIpv4SubnetCalculator',
  setup() {
    // ---- 状态：CIDR 输入 / 错误 / 解析与子网结果 ----
    const { t } = useI18n()
    const input = ref('192.168.1.1/24')
    const error = ref('')

    // 解析副作用（写 error）放 watchEffect：computed 内写 ref 属规则禁止的反模式；
    // parsedInput/info 有先后依赖，合并进同一个 effect 保证错误归属一致
    const parsedInput = ref<ReturnType<typeof parseCidrNotation> | null>(null)
    const info = ref<ReturnType<typeof calculateSubnet> | null>(null)
    watchEffect(() => {
      try {
        const r = parseCidrNotation(input.value)
        parsedInput.value = r
        error.value = ''
      } catch (e) {
        parsedInput.value = null
        info.value = null
        error.value = (e as Error).message
        return
      }
      const p = parsedInput.value
      if (!p) {
        info.value = null
        return
      }
      try {
        info.value = calculateSubnet(p.ip, p.cidr)
      } catch (e) {
        info.value = null
        error.value = (e as Error).message
      }
    })

    // ---- 派生：地址行 + 子网平移 ----
    const rows = computed(() => {
      if (!info.value) return []
      const s = info.value
      return [
        { label: t('tools.ui.subnetNetwork'), value: `${s.network}/${s.cidr}` },
        { label: t('tools.ui.subnetBroadcast'), value: s.broadcast },
        { label: t('tools.ui.subnetMask'), value: s.mask },
        { label: t('tools.ui.subnetWildcard'), value: s.wildcard },
        { label: t('tools.ui.subnetBinaryMask'), value: s.binaryMask },
        { label: t('tools.ui.subnetFirstHost'), value: s.firstHost },
        { label: t('tools.ui.subnetLastHost'), value: s.lastHost },
        { label: t('tools.ui.subnetUsableHosts'), value: s.usableHosts.toLocaleString('zh-CN') },
        { label: t('tools.ui.subnetTotalAddresses'), value: s.totalAddresses.toLocaleString('zh-CN') }
      ]
    })

    /** 翻块：跳到当前网络 ± 1 个块大小 */
    const shiftBlock = (direction: 1 | -1) => {
      if (!info.value || !parsedInput.value) return
      const current = parseIpv4(info.value.network)
      const next = (current + direction * info.value.totalAddresses) >>> 0
      input.value = `${formatIpv4(next)}/${parsedInput.value.cidr}`
    }

    return () => (
      <ToolPageShell title={t('tools.item.ipv4-subnet-calculator.title')} description={t('tools.item.ipv4-subnet-calculator.desc')}>
        <div class="tool-plain__panel">
          <div class="tool-plain__result-row">
            <Input
              value={input.value}
              placeholder={t('tools.ui.subnetPlaceholder')}
              onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
            />
            <Button onClick={() => shiftBlock(-1)}>{t('tools.ui.subnetPrev')}</Button>
            <Button onClick={() => shiftBlock(1)}>{t('tools.ui.subnetNext')}</Button>
          </div>
          {error.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="transform-pane__error" role="alert">{error.value}</div>
            </>
          ) : rows.value.length ? (
            <>
              <div class="tool-plain__divider" />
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
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
