/**
 * 搜索接口管理面板（pan-crawl 设置页）
 * 列表 + 启用/默认/测试/编辑/删除操作；新增/编辑统一走 useModal 命令式弹窗承载 SearchProviderForm。
 */
import { defineComponent, ref, onMounted } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, message, Switch, Tag, Tooltip } from '@pkg/ui'
import { commonDelete } from '@pkg/utils'
import { useModal } from '@pkg/core'
import { usePanCrawlStore } from '@/store/pan-crawl'
import '../styles.scss'
import {
  listSearchProviders,
  addSearchProvider,
  updateSearchProvider,
  deleteSearchProvider,
  setDefaultSearchProvider,
  toggleSearchProvider,
  testSearchProvider,
  type SearchProviderConfig,
  type AddSearchProviderParams
} from '@/api/pan-crawl/search-provider'
import SearchProviderForm from './SearchProviderForm'

export default defineComponent({
  name: 'SearchProviderManager',
  setup() {
    const { t } = useI18n();
    // ---- 面板状态：列表 / 加载态 / 正在测试的接口 id ----
    const store = usePanCrawlStore()
    const providers = ref<SearchProviderConfig[]>([])
    const loading = ref(false)
    const testingId = ref<string | null>(null)

    const fetchProviders = async () => {
      loading.value = true
      try {
        const res = await listSearchProviders()
        if (res?.isSuccess()) {
          providers.value = res.getData() || []
        }
      } finally {
        loading.value = false
      }
    }

    onMounted(fetchProviders)

    const handleAdd = () => openFormModal(null)

    const handleEdit = (provider: SearchProviderConfig) => openFormModal(provider)

    const handleDelete = (provider: SearchProviderConfig) => {
      // commonDelete：确认 + 高危防线统一；成功/失败提示由 api 层 reqToast 负责（successMsg 静默防双弹）
      commonDelete(
        { name: provider.name, id: provider.id, tip: '删除搜索接口', successMsg: '' },
        deleteSearchProvider,
        fetchProviders
      )
    }

    const handleSetDefault = async (id: string) => {
      await setDefaultSearchProvider(id)
      await fetchProviders()
    }

    // ---- 行操作：启用切换 / 连通性测试（测试态由 testingId 驱动按钮 loading）----
    const handleToggle = async (id: string, isEnabled: boolean) => {
      await toggleSearchProvider(id, isEnabled)
      await fetchProviders()
    }

    const handleTest = async (id: string) => {
      testingId.value = id
      try {
        const res = await testSearchProvider(id)
        // HTTP 层失败 toast 已由 api 层统一提示，这里只流程退出；业务级结果由 data.success 区分
        if (!res?.isSuccess()) return
        const data = res.getData()
        if (!data) return
        if (data.success) {
          message.success(data.message)
        } else {
          message.error(data.message || '测试失败')
        }
      } finally {
        testingId.value = null
      }
    }

    // ---- 表单提交：新增 / 编辑（内置 provider 去 type 后更新）----
    const submitForm = async (data: AddSearchProviderParams, editing: SearchProviderConfig | null) => {
      if (editing) {
        // 内置 provider 不允许改 type，但后端已校验，这里再过滤一次
        const submitData: any = { ...data }
        if (editing.isBuiltIn) {
          delete submitData.type
        }
        await updateSearchProvider(editing.id, submitData)
      } else {
        await addSearchProvider(data)
      }
      await fetchProviders()
    }

    // ---- 弹窗：useModal 承载 SearchProviderForm（提交成功后关闭并刷新列表）----
    // 表单弹窗统一走 useModal 命令式体系（ESC/遮罩关闭/焦点管理由 Modal 提供，§17.10）
    const openFormModal = (provider: SearchProviderConfig | null) => {
      let modal: { close?: () => void } | null = null
      modal = useModal({
        title: provider ? '编辑搜索接口' : '添加搜索接口',
        width: 520,
        content: () => (
          <SearchProviderForm
            provider={provider}
            onSubmit={async (data: AddSearchProviderParams) => {
              await submitForm(data, provider)
              modal?.close?.()
            }}
            onCancel={() => modal?.close?.()}
          />
        )
      })
    }

    const PROVIDER_TYPE_LABEL: Record<string, string> = {
      serpapi: 'SerpAPI',
      bocha: '博查API',
      duckduckgo: 'DuckDuckGo',
      tgChannel: 'TG 网盘频道'
    }

    return () => (
      <section class="pan-crawl-panel pan-crawl-search-provider-manager">
        <div class="pan-crawl-panel__heading">
          <div>
            <h3>{t("setting.provider.pageTitle")}</h3>
            <p>{t("setting.provider.pageDesc")}</p>
          </div>
          <Button type="primary" onClick={handleAdd}>{t("setting.provider.addBtn")}</Button>
        </div>

        <div class="search-provider-list">
          {providers.value.map(provider => (
            <div key={provider.id} class="search-provider-item">
              <div class="search-provider-item__header">
                <div class="search-provider-item__info">
                  <span class="search-provider-item__name">{provider.name}</span>
                  <Tag color="blue">{PROVIDER_TYPE_LABEL[provider.type] || provider.type}</Tag>
                  {provider.isBuiltIn && <Tag color="purple">{t("setting.provider.tagBuiltin")}</Tag>}
                  {provider.isDefault && <Tag color="green">{t("setting.provider.tagDefault")}</Tag>}
                  {!provider.isEnabled && <Tag color="orange">{t("setting.provider.tagDisabled")}</Tag>}
                </div>
                <div class="search-provider-item__actions">
                  <Tooltip title={provider.isEnabled ? '点击禁用' : '点击启用'}>
                    <Switch
                      checked={provider.isEnabled}
                      onChange={(checked) => handleToggle(provider.id, checked === true)}
                    />
                  </Tooltip>
                  {!provider.isDefault && provider.isEnabled && (
                    <Button size="small" onClick={() => handleSetDefault(provider.id)}>{t("setting.provider.setDefault")}</Button>
                  )}
                  <Button size="small" onClick={() => handleTest(provider.id)} loading={testingId.value === provider.id}>
                    {t("setting.provider.testBtn")}
                  </Button>
                  <Button size="small" onClick={() => handleEdit(provider)}>{t("setting.provider.editBtn")}</Button>
                  {!provider.isBuiltIn && (
                    <Button size="small" danger onClick={() => handleDelete(provider)}>{t("perm.action.delete")}</Button>
                  )}
                  {provider.isBuiltIn && (
                    <Tooltip title={t("setting.provider.builtinDelTip")}>
                      <Button size="small" disabled>{t("perm.action.delete")}</Button>
                    </Tooltip>
                  )}
                </div>
              </div>
              <div class="search-provider-item__config">
                {provider.type === 'serpapi' && (
                  <>
                    <span>{t("setting.provider.lblEngine")} {provider.config.engine || 'google'}</span>
                    <span>{t("setting.provider.lblLang")} {provider.config.language || 'zh-cn'}</span>
                    <span>{t("setting.provider.lblCountry")} {provider.config.country || 'cn'}</span>
                  </>
                )}
                {provider.type === 'bocha' && (
                  <>
                    <span>{t("setting.provider.lblSearchType")} {provider.config.searchType === 'ai' ? t("setting.provider.aiSearch") : t("setting.provider.webSearch")}</span>
                    <span>{t("setting.provider.lblFreshness")} {provider.config.freshness || 'noLimit'}</span>
                    <span>{t("setting.provider.lblCount")} {provider.config.count || 10}</span>
                  </>
                )}
                {provider.type === 'duckduckgo' && (
                  <>
                    <span>{t("setting.provider.lblRegion")} {provider.config.region || 'cn'}</span>
                    <span>{t("setting.provider.lblMaxResults")} {provider.config.maxResults || 10}</span>
                    <span>{t("setting.provider.lblTimeout")} {provider.config.timeoutMs || 15000}ms</span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    )
  }
})