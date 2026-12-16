import { defineComponent, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { CardLink } from '@/components'
import type { RouteMeta } from '@/router/routeMeta'
import { useSeoMeta } from '@/composables/useSeoMeta'
import './style.scss'

export default defineComponent({
  name: 'Welcome',
  props: {},
  emits: [''],
  setup(props, { emit }) {
    const { t } = useI18n()
    // 传 getter 而非对象字面量：t() 需在 watchEffect 内每次重新求值，否则切语言时
    // title/description 固化为 setup 时的中文（页签标题不随语言变）。
    useSeoMeta(() => ({
      title: t('seo.welcomeTitle'),
      description: t('seo.welcomeDescription'),
      keywords: t('seo.welcomeKeywords').split(','),
      url: '/welcome',
      type: 'website',
      siteName: t('seo.siteName')
    }))

    onMounted(() => {
      // 触发预渲染就绪事件（prerender 插件会等待这个事件再捕获 HTML）
      document.dispatchEvent(new Event('render-event'))
    })

    const links = [
      {
        url: '/resume/home',
        title: '我的简历',
        description: '查看和管理你的简历',
        image: `${import.meta.env.BASE_URL}images/welcome/resume.png`,
        useRouter: true,
        target: '_blank'
      },
      {
        url: '/share/home',
        title: '资源分享',
        description: '发现并分享全网优质网盘资源',
        image: `${import.meta.env.BASE_URL}images/welcome/share.png`,
        useRouter: true,
        target: '_blank'
      }
    ]

    return () => {
      return (
        <div class="welcome-page">
          <CardLink links={links} />
        </div>
      )
    }
  }
})

export const routeMeta: RouteMeta = {
  title: '欢迎页',
  // 设置排序，越小越靠前（0=菜单第一位；与 3D汽车展示同为 0 时按注册序 car3d 在前，故 car3d 让位 1）
  order: 0,
  // 留空字符串表示自动跳转到本目录排序最靠前的子路由
  redirect: '',
  // 2026-11-17 恢复侧边菜单入口并固定第一位（此前 2026-11-03 曾隐藏）
  hideInMenu: false,
  icon: 'more2'
}
