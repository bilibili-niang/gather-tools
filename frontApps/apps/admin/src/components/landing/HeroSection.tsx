import { computed, defineComponent, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { Icon } from '@pkg/ui'
import { getShareLandingSummary, type ShareLandingSummary } from '@/api/share'
import { PLATFORM_LABELS } from '@/constants/share'
import './HeroSection.scss'

/** 平台覆盖条静态兜底（接口失败时展示，去掉「其他」） */
const PLATFORM_CHIPS = Object.entries(PLATFORM_LABELS)
  .filter(([value]) => value !== 'OTHER')
  .map(([, label]) => label)

/** 统计区三项标签（顺序固定，值未就绪时数字位渲染骨架占位，布局不跳动） */
const STAT_KEYS = ['sharePublic.landing.statShares', 'sharePublic.landing.statPlatforms', 'sharePublic.landing.statMovies'] as const

/** 骨架平台条占位 chip 的宽度档（错落模拟真实 chips 的长度差异） */
const PLATFORM_SKELETON_WIDTHS = ['lg', 'md', 'sm', 'md', 'lg', 'sm', 'md'] as const

export default defineComponent({
  name: 'HeroSection',
  setup() {
    // ---- 状态：搜索词 / 输入引用 / 摘要数据与其三态 ----
    const { t } = useI18n()
    const router = useRouter()
    const keyword = ref('')
    const searchInput = ref<HTMLInputElement | null>(null)
    /** loading=骨架占位；ready=真实数据；failed=数字占位「--」/平台条静态兜底 */
    const summaryState = ref<'loading' | 'ready' | 'failed'>('loading')
    const summary = ref<ShareLandingSummary | null>(null)

    onMounted(async () => {
      const res = await getShareLandingSummary()
      // 失败 toast 已由 api 层统一提示；置 failed 态展示「--」占位与静态平台条兜底
      if (res?.isSuccess()) {
        summary.value = res.getData()
        summaryState.value = 'ready'
        return
      }
      summaryState.value = 'failed'
    })

    // ---- 派生展示数据：统计数字 / 平台覆盖条（随摘要三态切换） ----
    const statItems = computed(() => {
      const platformCount = summary.value
        ? summary.value.platforms.filter((p) => p.platform !== 'OTHER').length
        : null
      return STAT_KEYS.map((key) => {
        let value = '--'
        if (summaryState.value === 'ready' && summary.value) {
          value =
            key === 'sharePublic.landing.statShares'
              ? String(summary.value.stats.totalShares)
              : key === 'sharePublic.landing.statPlatforms'
                ? String(platformCount ?? '--')
                : String(summary.value.stats.movieCount)
        }
        return { key, label: t(key), value }
      })
    })

    /** 平台覆盖条：ready 展示库内实际平台（按资源量降序）；failed 回退静态全量 */
    const platformChips = computed(() => {
      if (summaryState.value !== 'ready' || !summary.value) {
        return PLATFORM_CHIPS.map((label) => ({ key: label, label }))
      }
      return summary.value.platforms
        .filter((p) => p.platform !== 'OTHER')
        .map((p) => ({ key: p.platform, label: PLATFORM_LABELS[p.platform] ?? p.platform }))
    })

    // ---- 交互 / 主渲染 ----
    /** 回车或点击按钮：带词跳转资源首页（share/home 读取 ?keyword= 预填首查） */
    const handleSearch = () => {
      const kw = keyword.value.trim()
      router.push({ path: '/share/home', query: kw ? { keyword: kw } : undefined })
    }

    /** 显式清空：与首页/搜索页 × 清空交互对齐；不用 type=search 以免与浏览器原生 × 重复 */
    const handleClear = () => {
      keyword.value = ''
      searchInput.value?.focus()
    }

    return () => (
      <section class="hero-section">
        <div class="hero-section__inner">
          <p class="hero-section__eyebrow" data-animate="fade-up">{t('sharePublic.landing.eyebrow')}</p>
          <h1 class="hero-section__title" data-animate="fade-up" data-animate-delay="100">
            {t('sharePublic.landing.titlePre')}<span class="hero-section__title-accent">{t('sharePublic.landing.titleAccent')}</span>{t('sharePublic.landing.titlePost')}
          </h1>
          <p class="hero-section__subtitle" data-animate="fade-up" data-animate-delay="200">
            {t('sharePublic.landing.subtitle')}
          </p>

          <div class="hero-section__search" data-animate="fade-up" data-animate-delay="300">
            <input
              ref={searchInput}
              class="hero-section__search-input"
              type="text"
              v-model={keyword.value}
              placeholder={t('sharePublic.landing.searchPlaceholder')}
              aria-label={t('sharePublic.landing.searchAria')}
              onKeydown={(e: KeyboardEvent) => {
                if (e.key === 'Enter') handleSearch()
              }}
            />
            {keyword.value && (
              <button
                class="hero-section__search-clear"
                type="button"
                aria-label={t('sharePublic.landing.clearSearchAria')}
                onClick={handleClear}
              >
                <Icon name="close" />
              </button>
            )}
            <button class="hero-section__search-btn" onClick={handleSearch}>
              {t('sharePublic.landing.searchBtn')}
            </button>
          </div>

          <ul class="hero-section__platforms" data-animate="fade-up" data-animate-delay="400">
            {summaryState.value === 'loading'
              ? PLATFORM_SKELETON_WIDTHS.map((width, i) => (
                  <li
                    key={`skeleton-${i}`}
                    class={`hero-section__platform-chip hero-section__platform-skeleton hero-section__platform-skeleton--${width}`}
                    aria-label={t('sharePublic.landing.platformLoadingAria')}
                  />
                ))
              : platformChips.value.map((chip) => (
                  <li key={chip.key} class="hero-section__platform-chip">{chip.label}</li>
                ))}
          </ul>

          {/* 首帧即渲染骨架占位（不再等接口回来才插 DOM）。刻意不接 data-animate：
              landing 的 IntersectionObserver 在 dev/慢主线下触发可延迟数秒,占位 loading
              必须立即可见,不能陪跑入场动画（原数字后插 DOM 时代因此禁止接,同理保留） */}
          <dl class="hero-section__stats">
            {statItems.value.map((item) => (
              <div key={item.key} class="hero-section__stat">
                <dt class="hero-section__stat-label">{item.label}</dt>
                <dd class="hero-section__stat-value">
                  {summaryState.value === 'loading' ? (
                    <span class="hero-section__stat-skeleton" role="status" aria-label={t('sharePublic.landing.statLoadingAria')} />
                  ) : (
                    item.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
    )
  }
})
