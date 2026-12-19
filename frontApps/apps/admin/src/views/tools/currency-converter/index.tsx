import { defineComponent, computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, InputNumber, Select, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'

export const routeMeta: RouteMeta = {
  title: '汇率转换器',
  description: '常用货币实时换算（站内后端代理 ECB 日更牌价，需联网）。',
  keywords: ['汇率', '货币', '美元', '换算', 'exchange'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

interface RatesPayload {
  base: string
  date: string
  rates: Record<string, number>
  fetchedAt: string
}

const COMMON_CURRENCIES = [
  'CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'KRW', 'SGD', 'AUD', 'CHF', 'THB', 'CAD', 'NZD', 'SEK', 'NOK', 'DKK'
]

/**
 * 汇率转换器（W5 C 类）：消费站内后端代理接口（/tool/exchange-rates），
 * 禁前端直连外网（AGENTS.md §17.14）；后端内存缓存 1h。
 */
export default defineComponent({
  name: 'ToolsCurrencyConverter',
  setup() {
    // ---- 状态：金额 / 源与目标币种 / 汇率 / 加载与错误态 ----
    const { t, locale } = useI18n()
    const amount = ref(100)
    const from = ref('CNY')
    const to = ref('USD')
    const payload = ref<RatesPayload | null>(null)
    const loading = ref(false)
    const error = ref('')

    // ---- 汇率拉取（本地兜底 + 在线 API） ----
    const fetchRates = async () => {
      loading.value = true
      error.value = ''
      try {
        const res = await fetch(`/api/tool/exchange-rates?base=${from.value}`)
        const json = (await res.json()) as { success: boolean; msg: string; data: RatesPayload }
        if (!json.success || !json.data) throw new Error(json.msg || t('tools.ui.currencyFetchFailed'))
        payload.value = json.data
      } catch (e) {
        error.value = (e as Error).message
      } finally {
        loading.value = false
      }
    }

    onMounted(fetchRates)

    // ---- 派生：汇率 / 换算结果 ----
    const rate = computed(() => {
      if (!payload.value) return null
      if (to.value === payload.value.base) return 1
      return payload.value.rates[to.value] ?? null
    })

    const converted = computed(() => {
      if (!rate.value) return null
      return Number((amount.value * rate.value).toFixed(2))
    })

    // 货币名为国际标准术语：用 Intl.DisplayNames 按当前 locale 生成，避免 16 币种×3 语翻译表
    const currencyOptions = (exclude: string) => {
      const names = new Intl.DisplayNames([locale.value], { type: 'currency' })
      return COMMON_CURRENCIES.filter((c) => c !== exclude).map((c) => ({
        label: `${c} ${names.of(c) ?? ''}`.trim(),
        value: c
      }))
    }

    return () => (
      <ToolPageShell title={t('tools.item.currency-converter.title')} description={t('tools.item.currency-converter.desc')}>
        <div class="tool-plain__panel">
          <p class="tool-plain__label">{t('tools.ui.currencyNetworkNote')}</p>
          <div class="tool-plain__controls">
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.currencyAmount')}</span>
              <InputNumber
                value={amount.value}
                min={0}
                onChange={(v: number | string | null) => (amount.value = Math.max(0, Number(v) || 0))}
              />
            </div>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.currencyFrom')}</span>
              <Select value={from.value} options={currencyOptions(to.value)} class="unit-pane__select"
                onChange={(v: string) => {
                  from.value = v
                  void fetchRates()
                }} />
            </div>
            <Button onClick={() => {
              const f = from.value
              from.value = to.value
              to.value = f
              void fetchRates()
            }}>⇄</Button>
            <div class="tool-plain__field">
              <span class="tool-plain__label">{t('tools.ui.currencyTo')}</span>
              <Select value={to.value} options={currencyOptions(from.value)} class="unit-pane__select"
                onChange={(v: string) => (to.value = v)} />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {error.value ? (
            <div class="transform-pane__error" role="alert">{error.value}</div>
          ) : loading.value ? (
            <p class="tool-plain__label">{t('tools.ui.currencyLoading')}</p>
          ) : converted.value !== null && rate.value ? (
            <>
              <span class="tool-plain__label">{t('tools.ui.result')}</span>
              <div class="tool-plain__result-row">
                <span class="tool-plain__big-number">{converted.value.toLocaleString('zh-CN')}</span>
                <span class="unit-pane__unit">{to.value}</span>
                <Button onClick={() => copyText(`${amount.value} ${from.value} = ${converted.value} ${to.value}`, t('tools.ui.copiedConverted'))}>
                  {t('tools.ui.copyShort')}
                </Button>
              </div>
              <div class="tool-plain__divider" />
              <div class="tool-plain__controls">
                <Tag color="blue">1 {from.value} = {rate.value} {to.value}</Tag>
                {payload.value ? <Tag>{t('tools.ui.currencyRateDate', { date: payload.value.date })}</Tag> : null}
              </div>
            </>
          ) : (
            <p class="tool-plain__label">{t('tools.ui.currencyNoRate', { code: to.value })}</p>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
