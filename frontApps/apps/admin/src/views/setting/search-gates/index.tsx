/**
 * 搜索闸门配置页
 * 路由：/setting/search-gates
 * 职责：控制公开搜索的文件树门槛、上架状态门槛与资源来源白名单
 * 数据源：搜索闸门配置读取、保存接口
 */
import { defineComponent, ref, onMounted } from 'vue'
import { useI18n } from "vue-i18n";
import { Button, Checkbox, message, Modal, Switch, Tag } from '@pkg/ui'
import { formatDate } from '@pkg/core'
import { adminGetSearchGates, adminSaveSearchGates } from '@/api/share'
import type { ShareSearchGates } from '@/api/share'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '搜索闸门配置',
  description: '控制 C 端公开搜索的放行口径：文件树门槛、上架状态门槛与资源来源白名单。',
  keywords: ['搜索', '闸门', '公开口径', '下架'],
  order: 12,
  requiresAuth: true,
  role: 'admin'
}

// ---- 常量与枚举：公开搜索允许的资源来源类型 ----
const SOURCE_TYPE_OPTIONS: Array<{ value: ShareSearchGates['sourceTypes'][number]; label: string; desc: string }> = [
  { value: 'crawl', label: '爬取（crawl）', desc: 'PanCrawl 任务爬取入库的资源' },
  { value: 'import', label: '批量导入（import）', desc: 'Excel 批量备份收录的资源' },
  { value: 'excel', label: '人工收录（excel）', desc: '后台 Excel 导入的人工收录行' }
]

export default defineComponent({
  name: 'SearchGatesSetting',
  setup() {
    const { t } = useI18n();
    // ---- 页面状态：加载、保存、配置状态与三项闸门开关 ----
    const loading = ref(true)
    const saving = ref(false)
    const configured = ref(false)
    const updatedAt = ref<string | null>(null)
    const requireHasTree = ref(true)
    const requireOnline = ref(true)
    const selectedSourceTypes = ref<ShareSearchGates['sourceTypes']>(['crawl', 'import'])

    // ---- 配置读取与保存 ----
    const fetchConfig = async () => {
      loading.value = true
      try {
        const res = await adminGetSearchGates()
        if (res?.isSuccess()) {
          const data = res.getData()
          if (!data) return
          configured.value = data.configured
          updatedAt.value = data.updatedAt
          requireHasTree.value = data.gates.requireHasTree
          requireOnline.value = data.gates.requireOnline
          selectedSourceTypes.value = [...data.gates.sourceTypes]
        }
      } finally {
        loading.value = false
      }
    }
    onMounted(fetchConfig)

    const toggleSource = (value: ShareSearchGates['sourceTypes'][number], checked: boolean) => {
      const set = new Set(selectedSourceTypes.value)
      if (checked) set.add(value)
      else set.delete(value)
      // 至少保留一个来源：公开列表永远需要至少一个 sourceType
      if (!set.size) {
        message.warning('至少保留一个资源来源')
        return
      }
      selectedSourceTypes.value = [...set]
    }

    const buildPayload = (): ShareSearchGates => ({
      requireHasTree: requireHasTree.value,
      requireOnline: requireOnline.value,
      sourceTypes: [...selectedSourceTypes.value]
    })

    const doSave = async () => {
      saving.value = true
      try {
        const res = await adminSaveSearchGates(buildPayload())
        if (res?.isSuccess()) {
          const data = res.getData()
          configured.value = true
          updatedAt.value = data?.updatedAt ?? null
          message.success('搜索闸门配置已保存，公开搜索口径即时生效（首页聚合最长 5 分钟收敛）')
        }
      } finally {
        saving.value = false
      }
    }

    // ---- 保存前确认：放开上架状态门槛属于高危操作 ----
    const handleSave = () => {
      if (!requireOnline.value) {
        Modal.confirm({
          title: '确认放开「上架状态门槛」？',
          content: '关闭后，AI 审查自动下架与管理员手动下架的资源将重新出现在 C 端公开搜索中，可能包含违规内容。确认继续？',
          okText: '确认放开',
          okType: 'danger',
          cancelText: '取消',
          onOk: () => doSave()
        })
        return
      }
      void doSave()
    }

    // ---- 单个闸门开关行渲染 ----
    const renderGateRow = (options: {
      key: 'requireHasTree' | 'requireOnline'
      title: string
      desc: string
      offWarn: string
    }) => (
      <div class="search-gates-setting__gate">
        <div class="search-gates-setting__gate-head">
          <Switch
            checked={options.key === 'requireHasTree' ? requireHasTree.value : requireOnline.value}
            onChange={(checked: unknown) => {
              const on = checked === true
              if (options.key === 'requireHasTree') requireHasTree.value = on
              else requireOnline.value = on
            }}
          />
          <span class="search-gates-setting__gate-title">{options.title}</span>
          {!(options.key === 'requireHasTree' ? requireHasTree.value : requireOnline.value) && (
            <Tag color="warning">{t("setting.provider.gates.released")}</Tag>
          )}
        </div>
        <p class="search-gates-setting__gate-desc">{options.desc}</p>
        {!(options.key === 'requireHasTree' ? requireHasTree.value : requireOnline.value) && (
          <p class="search-gates-setting__gate-warn">{options.offWarn}</p>
        )}
      </div>
    )

    return () => (
      <div class="search-gates-setting">
        <div class="search-gates-setting__header">
          <div>
            <p>{t("setting.provider.gates.desc")}</p>
          </div>
        </div>

        <div class="search-gates-setting__panel">
          <div class="search-gates-setting__status">
            {loading.value ? (
              <span class="search-gates-setting__status-text">{t("setting.provider.gates.loading")}</span>
            ) : configured.value ? (
              <>
                <span class="search-gates-setting__badge search-gates-setting__badge--on">{t("setting.provider.gates.configured")}</span>
                {updatedAt.value && <span class="search-gates-setting__time">{t("setting.provider.gates.updatedAt", { time: formatDate(updatedAt.value) })}</span>}
              </>
            ) : (
              <>
                <span class="search-gates-setting__badge search-gates-setting__badge--off">{t("setting.provider.gates.defaultGate")}</span>
                <span class="search-gates-setting__status-text">{t("setting.provider.gates.notSaved")}</span>
              </>
            )}
          </div>

          {renderGateRow({
            key: 'requireHasTree',
            title: '文件树门槛（hasTree）',
            desc: '开启后，仅「有文件树 / 磁力资源 / 已条目化」的资源出现在公开搜索；关闭后，爬回但尚未探出文件树、也未被条目化的资源同样可见。',
            offWarn: '已放开：无树且无条目边的资源将进入公开搜索（数量可能较大，信息暴露面扩大）。'
          })}

          {renderGateRow({
            key: 'requireOnline',
            title: '上架状态门槛（status）',
            desc: '开启后，仅「上架」资源出现在公开搜索；AI 审查自动下架与管理员手动下架的资源均不可见。',
            offWarn: '已放开（高危）：被 AI 审查下架与管理员手动下架的资源将重新公开可见。'
          })}

          <div class="search-gates-setting__gate">
            <div class="search-gates-setting__gate-head">
              <span class="search-gates-setting__gate-title">{t("setting.provider.gates.whitelistTitle")}</span>
            </div>
            <p class="search-gates-setting__gate-desc">{t("setting.provider.gates.whitelistDesc")}</p>
            <div class="search-gates-setting__sources">
              {SOURCE_TYPE_OPTIONS.map((opt) => (
                <label key={opt.value} class="search-gates-setting__source-item">
                  <Checkbox
                    checked={selectedSourceTypes.value.includes(opt.value)}
                    onChange={(e: { target: { checked: boolean } }) => toggleSource(opt.value, e.target.checked)}
                  >
                    {opt.label}
                  </Checkbox>
                  <span class="search-gates-setting__source-desc">{opt.desc}</span>
                </label>
              ))}
            </div>
          </div>

          <div class="search-gates-setting__actions">
            <Button type="primary" loading={saving.value} disabled={loading.value} onClick={handleSave}>
              {t("setting.provider.gates.saveCfg")}
            </Button>
            <span class="search-gates-setting__hint-inline">{t("setting.provider.gates.hint")}</span>
          </div>
        </div>
      </div>
    )
  }
})
