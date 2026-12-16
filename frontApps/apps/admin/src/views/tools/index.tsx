import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { Input, UiAntIcon } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import { TOOL_REGISTRY, TOOL_CATEGORIES, isToolAvailable, type ToolMeta } from '@/constants/tools'
import ToolPageShell from '@/components/ToolPageShell/index'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '工具箱',
  description:
    '攒点工具箱：时间计算器、JSON 格式化、正则测试、进制转换等免费在线小工具，打开即用，数据不出浏览器。',
  keywords: ['工具箱', '在线工具', '时间计算器', 'json 格式化', '正则测试', '单位转换'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 工具箱门户页（FR-A1/A2/A4/A5/A8）：分类锚点 + 卡片墙 + 搜索 +
 * 未上线「规划中」占位，全部由 TOOL_REGISTRY 驱动。
 */
export default defineComponent({
  name: 'ToolsPortal',
  setup() {
    const { t } = useI18n()
    const route = useRoute()
    const router = useRouter()
    const keyword = ref(typeof route.query.q === 'string' ? route.query.q : '')

    const availableCount = TOOL_REGISTRY.filter(isToolAvailable).length

    const filtered = computed(() => {
      const k = keyword.value.trim().toLowerCase()
      if (!k) return null
      return TOOL_REGISTRY.filter((item) =>
        [item.title, item.description, item.key, t(item.labelKey), t(item.descKey), ...item.keywords]
          .some((s) => s.toLowerCase().includes(k))
      )
    })

    const byCategory = computed(() =>
      TOOL_CATEGORIES.map((category) => ({
        category,
        tools: TOOL_REGISTRY.filter((item) => item.category === category.label)
      })).filter((group) => group.tools.length > 0)
    )

    const onSearch = (v: string) => {
      keyword.value = v
      router.replace({ query: v ? { q: v } : {} }).catch(() => {})
    }

    const goTool = (tool: ToolMeta) => {
      router.push(`/tools/${tool.key}`)
    }

    const renderCard = (tool: ToolMeta) => {
      const available = isToolAvailable(tool)
      return (
        <button
          key={tool.key}
          class={['tools-portal__card', { 'tools-portal__card--planned': !available }]}
          onClick={() => available && goTool(tool)}
          disabled={!available}
          title={available ? t(tool.descKey) : t('tools.ui.planned', { wave: tool.wave })}
        >
          <span class="tools-portal__card-icon">
            <UiAntIcon name={tool.icon} />
          </span>
          <span class="tools-portal__card-body">
            <span class="tools-portal__card-title">{t(tool.labelKey)}</span>
            <span class="tools-portal__card-desc">{t(tool.descKey)}</span>
          </span>
          {!available ? <span class="tools-portal__card-badge">{t('tools.ui.plannedBadge')}</span> : null}
        </button>
      )
    }

    return () => (
      <ToolPageShell
        title={t('tools.ui.portalTitle')}
        description={t('tools.ui.portalDesc', { total: TOOL_REGISTRY.length, available: availableCount })}
        backTo="/landing"
        backLabel={t('tools.ui.backHome')}
      >
        <div class="tools-portal__search">
          <Input
            value={keyword.value}
            placeholder={t('tools.ui.searchPlaceholder')}
            allowClear
            onChange={(e: { target: { value: string } }) => onSearch(e.target.value)}
          />
        </div>

        {filtered.value ? (
          filtered.value.length ? (
            <div class="tools-portal__grid">
              {filtered.value.map(renderCard)}
            </div>
          ) : (
            <p class="tools-portal__empty">{t('tools.ui.empty', { keyword: keyword.value })}</p>
          )
        ) : (
          byCategory.value.map((group) => (
            <section key={group.category.key} class="tools-portal__section" id={`cat-${group.category.key}`}>
              <h2 class="tools-portal__section-title">
                {t(`tools.category.${group.category.key}`)}
                <span class="tools-portal__section-count">{group.tools.length}</span>
              </h2>
              <div class="tools-portal__grid">{group.tools.map(renderCard)}</div>
            </section>
          ))
        )}
      </ToolPageShell>
    )
  }
})
