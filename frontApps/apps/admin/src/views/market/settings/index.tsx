/**
 * 订阅设置页（需求 §6 / 附录 C.9 #4）
 *
 * 订阅配置表单：maxAmount（档位提示）/ 邮件接收人 / 默认源开关 / 主源 / 方向级 enabled；
 * 标的池增删在「标的池」页；PUT subscription 整对象覆盖保存。
 */
import { defineComponent, onMounted, reactive, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, InputNumber, Select, Switch, Tag, message } from '@pkg/ui'
import { fetchLlmUsageToday, getSubscription, putSubscription, type LlmUsageToday, type MarketSubscription } from '@/api/market'
import { AMOUNT_LADDER, MAX_AMOUNT, SOURCE_NAME_META, sourceName } from '@/constants/market'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '订阅设置',
  order: 60,
  requiresAuth: true,
  role: 'admin'
}

export default defineComponent({
  name: 'MarketSettings',
  setup() {
    // ---- 状态：订阅配置表单 / 今日 LLM 用量 / 加载与保存态 ----
    const { t } = useI18n();
    const loading = ref(false)
    const saving = ref(false)
    const llmUsage = ref<LlmUsageToday | null>(null)
    const form = reactive<MarketSubscription>({
      maxAmount: MAX_AMOUNT,
      mail: { to: [] },
      sources: [],
      primarySource: 'eastmoney',
      directions: []
    })

    // ---- 配置加载：订阅配置 + 今日 LLM 用量（两路独立） ----
    const load = async () => {
      loading.value = true
      try {
        const res = await getSubscription()
        const data = res?.getData()
        if (data) {
          Object.assign(form, data)
        } else {
          message.error(t('market.ui.settings.loadFail'))
        }
      } finally {
        loading.value = false
      }
    }
    onMounted(() => void load())
    // T2-12：今日 LLM 用量（估算值，cron_config llm_usage:{date} 单一数据源）
    onMounted(() => {
      void fetchLlmUsageToday().then(r => {
        llmUsage.value = r?.getData() ?? null
      })
    })

    // ---- 交互：默认源开关（含主源回退） / 整对象保存 ----
    const toggleSource = (key: string, on: boolean) => {
      const set = new Set(form.sources)
      if (on) set.add(key)
      else set.delete(key)
      form.sources = Array.from(set)
      if (!set.has(form.primarySource)) {
        form.primarySource = Array.from(set)[0] ?? 'eastmoney'
      }
    }

    const handleSave = async () => {
      saving.value = true
      try {
        const res = await putSubscription({ ...form })
        if (res?.isSuccess()) {
          message.success(t('market.ui.settings.saved'))
        }
      } finally {
        saving.value = false
      }
    }

    // ---- 主渲染：LLM 用量 / 金额与收件人 / 数据源 / 方向开关 / 保存 ----
    return () => (
      <div class="ice-market-settings">
        {llmUsage.value && (
          <div class="ice-market-settings__section ice-market-settings__usage">
            <div class="ice-market-settings__title">{t("market.detail.events.settings.llmTitle", { date: llmUsage.value.date })}</div>
            <div class="ice-market-settings__usage-row">
              <span>{t("market.detail.events.settings.callVerb")} <b>{llmUsage.value.calls}</b> {t("market.detail.events.settings.callUnit")}</span>
              <span>tokens <b>{llmUsage.value.totalTokens.toLocaleString('zh-CN')}</b></span>
              <span>{t("market.detail.events.settings.costPrefix")} <b>{t("market.detail.events.settings.costApprox", { v: llmUsage.value.costEstimate })}</b></span>
              {Object.entries(llmUsage.value.byProvider).map(([k, v]) => (
                <span key={k}>{t("market.detail.events.settings.perModel", { k, calls: v.calls, tokens: v.totalTokens.toLocaleString('en-US') })}</span>
              ))}
            </div>
          </div>
        )}
        <div class="ice-market-settings__section">
          <div class="ice-market-settings__title">{t("market.detail.events.settings.amountPush")}</div>
          <div class="ice-market-settings__row">
            <span class="ice-market-settings__label">{t("market.detail.events.settings.amountLimit")}</span>
            <InputNumber
              min={0}
              max={MAX_AMOUNT}
              step={500}
              value={form.maxAmount}
              onUpdate:value={(v: number) => (form.maxAmount = v)}
            />
            <span class="ice-market-settings__hint">
              {t("market.detail.events.settings.amountHint", { ladder: AMOUNT_LADDER.join(' / '), max: MAX_AMOUNT })}
            </span>
          </div>
          <div class="ice-market-settings__row">
            <span class="ice-market-settings__label">{t("market.detail.events.settings.mailTo")}</span>
            <Select
              class="ice-market-settings__mail"
              mode="tags"
              tokenSeparators={[',', ';']}
              value={form.mail.to}
              placeholder={t("market.ui.settings.mailPlaceholder")}
              onUpdate:value={(v: string[]) => (form.mail.to = v)}
              options={form.mail.to.map(v => ({ value: v, label: v }))}
            />
          </div>
        </div>

        <div class="ice-market-settings__section">
          <div class="ice-market-settings__title">{t("market.detail.events.settings.sourceSwitches")}</div>
          <div class="ice-market-settings__sources">
            {Object.keys(SOURCE_NAME_META).map(k => (
              <div class="ice-market-settings__source" key={k}>
                <Switch size="small" checked={form.sources.includes(k)} onChange={(checked: any) => toggleSource(k, !!checked)} />
                <span class="ice-market-settings__source-name">{sourceName(k, t)}</span>
                {form.primarySource === k && <Tag color="red">{t("market.detail.events.settings.primary")}</Tag>}
              </div>
            ))}
          </div>
          <div class="ice-market-settings__row">
            <span class="ice-market-settings__label">{t("market.detail.events.settings.primary")}</span>
            <Select
              class="ice-market-settings__primary"
              value={form.primarySource}
              onUpdate:value={(v: string) => (form.primarySource = v)}
              options={form.sources.map(k => ({ value: k, label: sourceName(k, t) }))}
            />
          </div>
        </div>

        <div class="ice-market-settings__section">
          <div class="ice-market-settings__title">{t("market.detail.events.settings.dirSwitch")}</div>
          {form.directions.map(d => (
            <div class="ice-market-settings__row" key={d.key}>
              <Switch size="small" checked={d.enabled} onChange={(checked: any) => { d.enabled = !!checked }} />
              <span class="ice-market-settings__source-name">{d.label ?? d.key}</span>
              <span class="ice-market-settings__hint">
                {t("market.detail.events.settings.symbolStats", { n: d.symbols.length, watched: d.symbols.filter(s => s.watched).length, quotes: d.quoteSources.length, news: (d.newsSources ?? []).length })}
              </span>
            </div>
          ))}
        </div>

        <div class="ice-market-settings__footer">
          <Button type="primary" loading={saving.value} onClick={() => void handleSave()}>
            {t("market.detail.events.settings.saveCfg")}
          </Button>
        </div>
      </div>
    )
  }
})
