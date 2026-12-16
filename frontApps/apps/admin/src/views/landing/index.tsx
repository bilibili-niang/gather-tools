import { defineComponent, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import type { RouteMeta } from '@/router/routeMeta'
import { useSeoMeta } from '@/composables/useSeoMeta'
import './index.scss'
import '@/styles/scroll-animations.scss'
import LandingHeader from '@/components/landing/LandingHeader'
import HeroSection from '@/components/landing/HeroSection'
import HotResourcesSection from '@/components/landing/HotResourcesSection'
import BottomRevealSection from '@/components/landing/BottomRevealSection'
import FooterSection from '@/components/landing/FooterSection'

export default defineComponent({
  name: 'Landing',
  setup() {
    const { t } = useI18n()
    // SEO head 随语言切换重算：必须传 getter（函数），让 t() 在 watchEffect 内每次重新求值；
    // 传对象字面量会让 t() 在 setup 时固化成中文字符串，切语言时 i18n.global.locale 变化
    // 虽触发 watchEffect 重跑，但 title/description 仍是旧文案（页签标题不随语言变）。
    useSeoMeta(() => ({
      title: t('seo.landingTitle'),
      description: t('seo.landingDescription'),
      keywords: t('seo.landingKeywords').split(','),
      url: '/landing',
      type: 'website',
      siteName: t('seo.siteName')
    }))

    onMounted(() => {
      // 普通元素的观察器
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('animate-in')
              observer.unobserve(entry.target)
            }
          })
        },
        {
          threshold: 0.2,
          rootMargin: '0px 0px -100px 0px'
        }
      )

      // Footer 专用观察器 - 更严格的触发条件
      const footerObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('animate-in')
              footerObserver.unobserve(entry.target)
            }
          })
        },
        {
          threshold: 0.5, // 需要 50% 进入视口
          rootMargin: '0px 0px -50px 0px'
        }
      )

      // 底部信息区观察器 - 必须在用户"真正滚到接近底部"时才触发
      // 用更激进的 rootMargin：元素需要在视口下方 200px 内才视为可见
      const bottomRevealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              // 整段先入场
              entry.target.classList.add('animate-in')
              // 内部条目随后交错入场
              const items = entry.target.querySelectorAll('[data-animate="reveal-up-item"]')
              items.forEach((item) => bottomRevealObserver.observe(item))
              bottomRevealObserver.unobserve(entry.target)
            }
          })
        },
        {
          threshold: 0.05,
          rootMargin: '0px 0px -200px 0px'
        }
      )

      // 分别观察
      document.querySelectorAll('[data-animate]:not(.footer-section):not([data-animate="reveal-up"]):not([data-animate="reveal-up-item"])').forEach((el) => {
        observer.observe(el)
      })

      const footer = document.querySelector('.footer-section')
      if (footer) {
        footerObserver.observe(footer)
      }

      const bottomReveal = document.querySelector('.bottom-reveal-section')
      if (bottomReveal) {
        bottomRevealObserver.observe(bottomReveal)
      }

      // 触发预渲染就绪事件（prerender 插件会等待这个事件再捕获 HTML）
      document.dispatchEvent(new Event('render-event'))
    })

    return () => (
      <div class="landing-page">
        <LandingHeader />
        <main class="landing-main">
          <HeroSection />
          <HotResourcesSection />
          <BottomRevealSection />
          <FooterSection />
        </main>
      </div>
    )
  }
})

export const routeMeta: RouteMeta = {
  title: '首页',
  order: 0,
  hideInMenu: true,
  purePage: true
}
