/**
 * 搜索接口表单（新增/编辑共用，弹窗内容层）
 * 四类 provider（SerpAPI / 博查 / DuckDuckGo / TG 频道）按 type 切换配置区；
 * 编辑态回填 provider.config 并锁定 type 下拉（内置类型只读）。容器/遮罩由 Manager 的 useModal 提供。
 */
import { defineComponent, ref, watch, computed } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Input, Select, Switch, message } from '@pkg/ui'
import '../styles.scss'
import {
  type SearchProviderConfig,
  type SearchProviderType,
  type AddSearchProviderParams,
  ADDABLE_PROVIDER_TYPES,
  BUILT_IN_PROVIDER_TYPES
} from '@/api/pan-crawl/search-provider'

interface Props {
  provider?: SearchProviderConfig | null
  onSubmit: (data: AddSearchProviderParams) => Promise<void>
  onCancel: () => void
}

export default defineComponent({
  name: 'SearchProviderForm',
  props: {
    provider: {
      type: Object as () => SearchProviderConfig | null,
      default: null
    },
    onSubmit: {
      type: Function as unknown as () => (data: AddSearchProviderParams) => Promise<void>,
      required: true
    },
    onCancel: {
      type: Function as unknown as () => () => void,
      required: true
    }
  },
  setup(props) {
    const { t } = useI18n();
    // ---- 基础字段状态：名称 / 类型 / 开关 / 默认 / 优先级 / 加载态 ----
    const name = ref('')
    // 编辑模式 watch 会回填 provider.type（SearchProviderType 全量 7 值，含 bing/uapi 等非本表单可选类型），ref 放宽到全量联合
    const type = ref<SearchProviderType>('serpapi')
    const isEnabled = ref(true)
    const isDefault = ref(false)
    const priority = ref(0)
    const loading = ref(false)
    const isBuiltIn = computed(() => !!props.provider?.isBuiltIn)

    // ---- 四类 provider 配置草稿（按 type 只提交对应一组）----
    // SerpAPI 配置
    const serpApiKey = ref('')
    const serpEndpoint = ref('https://serpapi.com/search.json')
    const serpEngine = ref('google')
    const serpLanguage = ref('zh-cn')
    const serpCountry = ref('cn')
    const serpNum = ref(10)

    // 博查API 配置
    const bochaApiKey = ref('')
    const bochaSearchType = ref<'web' | 'ai'>('web')
    // 默认 oneWeek：与后端 BochaApiProvider 默认一致（2026-08-28 step2）
    const bochaFreshness = ref<'noLimit' | 'oneDay' | 'oneWeek' | 'oneMonth' | 'oneYear'>('oneWeek')
    const bochaCount = ref(10)

    // DuckDuckGo 配置（内置 provider，无需 apiKey）
    const ddgRegion = ref<'cn' | 'us' | 'wt'>('cn')
    const ddgMaxResults = ref(10)
    const ddgTimeoutMs = ref(15000)

    // TG 网盘频道配置（内置 provider；mirrorBase 留空走 cron_config telegramChannelMirror 单一数据源）
    const tgChannels = ref('Netdisk_Movies, Aliyun_4K_Movies')
    const tgTimeoutMs = ref(20000)
    const tgMaxMessages = ref(20)

    const engineOptions = [
      { label: 'Google', value: 'google' },
      { label: 'Bing', value: 'bing' },
      { label: '百度', value: 'baidu' }
    ]

    const searchTypeOptions = [
      { label: 'Web搜索', value: 'web' },
      { label: 'AI搜索', value: 'ai' }
    ]

    const freshnessOptions = [
      { label: '不限', value: 'noLimit' },
      { label: '一天内', value: 'oneDay' },
      { label: '一周内', value: 'oneWeek' },
      { label: '一月内', value: 'oneMonth' },
      { label: '一年内', value: 'oneYear' }
    ]

    const regionOptions = [
      { label: '中国 (cn)', value: 'cn' },
      { label: '海外 (us)', value: 'us' },
      { label: '全球 (wt)', value: 'wt' }
    ]

    // 新增 provider 时的可选 type（排除内置 type）
    const addableTypeOptions = [
      { label: 'SerpAPI', value: 'serpapi' },
      { label: '博查API', value: 'bocha' }
    ]

    // 编辑模式：含内置 type，但内置 type 的 select 禁用
    const editableTypeOptions = [
      ...addableTypeOptions,
      { label: 'DuckDuckGo（内置）', value: 'duckduckgo', disabled: true },
      { label: 'TG 网盘频道搜索（内置）', value: 'tgChannel', disabled: true }
    ]

    // ---- 编辑回填：watch provider 按 type 恢复各配置草稿（immediate 首跑）----
    watch(() => props.provider, (provider) => {
      if (provider) {
        name.value = provider.name
        type.value = provider.type
        isEnabled.value = provider.isEnabled
        isDefault.value = provider.isDefault
        priority.value = provider.priority

        if (provider.type === 'serpapi') {
          serpApiKey.value = provider.config.apiKey || ''
          serpEndpoint.value = provider.config.endpoint || 'https://serpapi.com/search.json'
          serpEngine.value = provider.config.engine || 'google'
          serpLanguage.value = provider.config.language || 'zh-cn'
          serpCountry.value = provider.config.country || 'cn'
          serpNum.value = provider.config.num || 10
        } else if (provider.type === 'bocha') {
          bochaApiKey.value = provider.config.apiKey || ''
          bochaSearchType.value = provider.config.searchType || 'web'
          // 旧记录若无 freshness 字段则视为 noLimit（保留历史默认），新创建走 oneWeek
          bochaFreshness.value = provider.config.freshness || 'noLimit'
          bochaCount.value = provider.config.count || 10
        } else if (provider.type === 'duckduckgo') {
          ddgRegion.value = provider.config.region || 'cn'
          ddgMaxResults.value = provider.config.maxResults || 10
          ddgTimeoutMs.value = provider.config.timeoutMs || 15000
        } else if (provider.type === 'tgChannel') {
          tgChannels.value = (provider.config.channels || []).join(', ')
          tgTimeoutMs.value = provider.config.timeoutMs || 20000
          tgMaxMessages.value = provider.config.maxMessages || 20
        }
      }
    }, { immediate: true })

    // ---- 提交：按 type 校验并组装 config，回调父组件（内置 type 由 Manager 去掉）----
    const handleSubmit = async () => {
      if (!name.value.trim()) {
        message.warning('请输入名称')
        return
      }

      let config: Record<string, any> = {}
      if (type.value === 'serpapi') {
        if (!serpApiKey.value.trim()) {
          message.warning('请输入 SerpAPI Key')
          return
        }
        config = {
          apiKey: serpApiKey.value.trim(),
          endpoint: serpEndpoint.value.trim(),
          engine: serpEngine.value,
          language: serpLanguage.value,
          country: serpCountry.value,
          num: serpNum.value
        }
      } else if (type.value === 'bocha') {
        if (!bochaApiKey.value.trim()) {
          message.warning('请输入博查API Key')
          return
        }
        config = {
          apiKey: bochaApiKey.value.trim(),
          searchType: bochaSearchType.value,
          freshness: bochaFreshness.value,
          count: bochaCount.value
        }
      } else if (type.value === 'duckduckgo') {
        // DuckDuckGo 无需 apiKey
        config = {
          region: ddgRegion.value,
          maxResults: ddgMaxResults.value,
          timeoutMs: ddgTimeoutMs.value
        }
      } else if (type.value === 'tgChannel') {
        const channels = tgChannels.value.split(/[,，\s]+/).map((c) => c.trim().replace(/^@/, '')).filter(Boolean)
        if (channels.length === 0) {
          message.warning('请输入至少一个频道名')
          return
        }
        config = {
          channels,
          timeoutMs: tgTimeoutMs.value,
          maxMessages: tgMaxMessages.value
        }
      }

      loading.value = true
      try {
        await props.onSubmit({
          name: name.value.trim(),
          // 新增模式 type 下拉仅 serpapi/bocha 可选（addableTypeOptions），恒满足契约；
          // 编辑内置 provider 时 Manager 端 submitForm 会 delete type 再走 update
          type: type.value as AddSearchProviderParams['type'],
          isEnabled: isEnabled.value,
          isDefault: isDefault.value,
          priority: priority.value,
          config
        })
      } finally {
        loading.value = false
      }
    }

    // ---- 主渲染：通用字段 + 按 type 切换的配置区 + 底部操作 ----
    return () => (
      // 弹窗容器（遮罩/标题/关闭）由 Manager 的 useModal 提供，本组件只渲染表单内容层
      <div class="search-provider-modal-form">
        <div class="search-provider-modal-form__body">
          <div class="form-group">
            <label>{t("setting.providerForm.fName")}</label>
            <Input v-model={name.value} placeholder="例如：我的SerpAPI" />
          </div>

          <div class="form-group">
            <label>{t("setting.providerForm.fApiType")}</label>
            <Select
              value={type.value}
              onChange={(val: string) => { type.value = val as typeof type.value }}
              options={props.provider ? editableTypeOptions : addableTypeOptions}
              disabled={!!props.provider}
            />
            {isBuiltIn.value && (
              <div class="form-hint">{t("setting.providerForm.builtinHint")}</div>
            )}
          </div>

          <div class="form-group">
            <label>{t("setting.providerForm.fEnabled")}</label>
            <Switch v-model:checked={isEnabled.value} />
          </div>

          <div class="form-group">
            <label>{t("setting.providerForm.fDefault")}</label>
            <Switch v-model:checked={isDefault.value} />
          </div>

          <div class="form-group">
            <label>{t("setting.providerForm.fPriority")}</label>
            <Input type="number" v-model={priority.value} min={0} />
          </div>

          {type.value === 'serpapi' && (
            <div class="form-section">
              <h4>{t("setting.providerForm.serpTitle")}</h4>
              <div class="form-group">
                <label>API Key</label>
                <Input v-model={serpApiKey.value} placeholder="请输入 SerpAPI Key" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fEndpoint")}</label>
                <Input v-model={serpEndpoint.value} placeholder="https://serpapi.com/search.json" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fEngine")}</label>
                <Select value={serpEngine.value} onChange={(val: string) => { serpEngine.value = val }} options={engineOptions} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fLang")}</label>
                <Input v-model={serpLanguage.value} placeholder="zh-cn" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fCountry")}</label>
                <Input v-model={serpCountry.value} placeholder="cn" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fPerPage")}</label>
                <Input type="number" v-model={serpNum.value} min={1} max={20} />
              </div>
            </div>
          )}

          {type.value === 'bocha' && (
            <div class="form-section">
              <h4>{t("setting.providerForm.bochaTitle")}</h4>
              <div class="form-group">
                <label>API Key</label>
                <Input v-model={bochaApiKey.value} placeholder="请输入博查API Key（sk-开头）" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fSearchType")}</label>
                <Select value={bochaSearchType.value} onChange={(val: string) => { bochaSearchType.value = val as 'web' | 'ai' }} options={searchTypeOptions} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fFreshness")}</label>
                <Select value={bochaFreshness.value} onChange={(val: string) => { bochaFreshness.value = val as any }} options={freshnessOptions} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fCount")}</label>
                <Input type="number" v-model={bochaCount.value} min={1} max={50} />
              </div>
            </div>
          )}

          {type.value === 'duckduckgo' && (
            <div class="form-section">
              <h4>{t("setting.providerForm.ddgTitle")}</h4>
              <div class="form-hint form-hint--muted">
                {t("setting.providerForm.ddgHint")}
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fRegion")}</label>
                <Select value={ddgRegion.value} onChange={(val: string) => { ddgRegion.value = val as any }} options={regionOptions} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fMaxResults")}</label>
                <Input type="number" v-model={ddgMaxResults.value} min={1} max={50} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fTimeout")}</label>
                <Input type="number" v-model={ddgTimeoutMs.value} min={1000} max={60000} />
              </div>
            </div>
          )}

          {type.value === 'tgChannel' && (
            <div class="form-section">
              <h4>{t("setting.providerForm.tgTitle")}</h4>
              <div class="form-hint form-hint--muted">
                {t("setting.providerForm.tgHint")}
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fChannels")}</label>
                <Input type="textarea" v-model={tgChannels.value} placeholder="Netdisk_Movies, Aliyun_4K_Movies" />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fChannelLimit")}</label>
                <Input type="number" v-model={tgMaxMessages.value} min={1} max={50} />
              </div>
              <div class="form-group">
                <label>{t("setting.providerForm.fTimeout")}</label>
                <Input type="number" v-model={tgTimeoutMs.value} min={5000} max={60000} />
              </div>
            </div>
          )}
        </div>

        <div class="search-provider-modal-form__footer">
          <Button onClick={props.onCancel}>{t("core.confirm.cancel")}</Button>
          <Button type="primary" loading={loading.value} onClick={handleSubmit}>
            {props.provider ? '保存' : '添加'}
          </Button>
        </div>
      </div>
    )
  }
})