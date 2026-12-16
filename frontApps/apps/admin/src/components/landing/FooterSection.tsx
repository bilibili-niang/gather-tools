import { defineComponent, ref, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import { LANDING_FULL_NAME, LANDING_COPYRIGHT } from '@/constants'
import './FooterSection.scss'

/**
 * 页脚区域 + 回到顶部按钮
 * - 点击回顶按钮将 landing-main 滚动容器归零
 * - 按钮仅在 main 已滚动超过一屏时显示（避免顶部时也亮着）
 */
export default defineComponent({
  name: 'FooterSection',
  setup() {
    const { t } = useI18n()
    const showBackTop = ref(false)

    /** 检测内部滚动容器是否已滚过阈值 */
    const checkScroll = () => {
      const main = document.querySelector('.landing-main') as HTMLElement | null
      showBackTop.value = !!main && main.scrollTop > window.innerHeight * 0.5
    }

    onMounted(() => {
      const main = document.querySelector('.landing-main')
      if (main) {
        main.addEventListener('scroll', checkScroll, { passive: true })
        // 初始检查一次（刷新后可能已在底部）
        checkScroll()
      }
    })

    onBeforeUnmount(() => {
      const main = document.querySelector('.landing-main')
      if (main) {
        main.removeEventListener('scroll', checkScroll)
      }
    })

    /** 平滑滚回 landing-main 顶部 */
    const scrollToTop = () => {
      const main = document.querySelector('.landing-main') as HTMLElement | null
      if (!main) return
      main.scrollTo({ top: 0, behavior: 'smooth' })
    }

    return () => (
      <footer class="footer-section" id="about" data-animate="fade-up" data-animate-delay="400">
        <div class="footer-section__inner">
          <div class="footer-section__brand">
            <span class="footer-section__name">{LANDING_FULL_NAME}</span>
          </div>
          <p class="footer-section__copyright">
            {LANDING_COPYRIGHT}
          </p>
        </div>

        {/* 回到顶部按钮 */}
        {showBackTop.value && (
          <button
            type="button"
            class="footer-section__back-top"
            onClick={scrollToTop}
            aria-label={t('sharePublic.landing.backTop')}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 15l-6-6-6 6" />
            </svg>
          </button>
        )}
      </footer>
    )
  }
})
