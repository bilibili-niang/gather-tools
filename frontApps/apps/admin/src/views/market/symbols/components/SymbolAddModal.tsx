/**
 * 添加标的弹层内容（需求 §6 / 附录 C.8 #2）
 *
 * 纯表单内容组件，弹层壳由父页 useModal 命令式承载（use-crud-form 分级②三环节）：
 * antd Select 远程搜索（防抖 300ms）→ 后端 fundsuggest 代理（/api/market/symbol/search）；
 * 选中回填代码/名称；支持手输兜底（Enter 直接以输入文本为代码入池，类型手选）。
 */
import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Input, Select, message } from '@pkg/ui'
import { searchSymbols, type MarketSymbol, type SymbolCandidate } from '@/api/market'
import { symbolTypeOf } from '@/constants/market'

const SYMBOL_TYPE_OPTIONS = [
  { value: 'etf', label: 'ETF' },
  { value: 'fund', labelKey: 'market.ui.symbolType.fund', label: '场外基金' },
  { value: 'stock', labelKey: 'market.ui.symbolType.stock', label: '股票' },
  { value: 'rate', labelKey: 'market.ui.symbolType.rate', label: '利率/指标' }
]

export default defineComponent({
  name: 'MarketSymbolAddModal',
  props: {
    onConfirm: { type: Function as any, required: true },
    onClose: { type: Function as any, required: true }
  },
  setup(props) {
    // ---- 搜索状态：关键词 / 候选 / 选中项 / 防抖定时器 ----
    const { t } = useI18n();
    const keyword = ref('')
    const options = ref<SymbolCandidate[]>([])
    const searching = ref(false)
    const selected = ref<SymbolCandidate | null>(null)
    const manualType = ref('etf')
    let searchTimer: ReturnType<typeof setTimeout> | null = null

    // ---- 搜索交互：防抖搜索 / 选中候选 / 确认回调 ----
    const doSearch = async (text: string) => {
      searching.value = true
      try {
        const res = await searchSymbols(text, 12)
        const data = res?.getData()
        options.value = data ?? []
      } finally {
        searching.value = false
      }
    }

    /** 远程搜索：防抖 300ms（验收 P95≤300ms 口径；输入即重置计时器） */
    const handleSearch = (text: string) => {
      keyword.value = text
      selected.value = null
      if (searchTimer) clearTimeout(searchTimer)
      searchTimer = setTimeout(() => {
        const v = text.trim()
        if (v) void doSearch(v)
        else options.value = []
      }, 300)
    }
    onBeforeUnmount(() => {
      if (searchTimer) clearTimeout(searchTimer)
    })

    const handleSelect = (value: string) => {
      selected.value = options.value.find(o => o.code === value) ?? null
    }

    /** 手输兜底：无选中候选时以输入文本为代码（如 171.CN10Y 这类自维护指标键） */
    const handleConfirm = () => {
      if (selected.value) {
        props.onConfirm([
          {
            code: selected.value.code,
            name: selected.value.name || selected.value.company || undefined,
            // #10：type 按候选推导（原硬编码 fund——5 开头场内基金进不了持仓穿透白名单）
            type: symbolTypeOf(selected.value.code, selected.value.category),
            watched: true
          }
        ])
        props.onClose()
        return
      }
      const manual = keyword.value.trim()
      if (!manual) {
        message.warning(t('market.ui.symbolAdd.warnNoSelection'))
        return
      }
      props.onConfirm([{ code: manual, name: undefined, type: manualType.value, watched: true }])
      props.onClose()
    }

    return () => (
      <div class="ice-market-symbol-add">
        <div class="ice-market-symbol-add__field">
          <span class="ice-market-symbol-add__label">{t("market.detail.events.add.searchLabel")}</span>
          <Select
            class="ice-market-symbol-add__select"
            showSearch
            value={selected.value?.code ?? undefined}
            filterOption={false}
            loading={searching.value}
            placeholder={t("market.ui.symbolAdd.searchPlaceholder")}
            notFoundContent={keyword.value ? t('market.ui.symbolAdd.noCandidates') : t('market.ui.symbolAdd.typeToSearch')}
            onSearch={handleSearch}
            onChange={handleSelect}
            options={options.value.map(o => ({
              value: o.code,
              label: `${o.code} ${o.name}${o.company ? `（${o.company}）` : ''}`
            }))}
          />
        </div>
        <div class="ice-market-symbol-add__field">
          <span class="ice-market-symbol-add__label">{t("market.detail.events.add.manualLabel")}</span>
          <Select
            class="ice-market-symbol-add__select"
            v-model:value={manualType.value}
            options={SYMBOL_TYPE_OPTIONS.map(o => ({ ...o, label: o.labelKey ? t(o.labelKey) : o.label }))}
          />
        </div>
        <div class="ice-market-symbol-add__tip">{t("market.detail.events.add.tip")}</div>
        <div class="ice-market-symbol-add__actions">
          <Button onClick={props.onClose}>{t("core.confirm.cancel")}</Button>
          <Button type="primary" onClick={handleConfirm}>
            {t("market.detail.events.add.confirmAdd")}
          </Button>
        </div>
      </div>
    )
  }
})
