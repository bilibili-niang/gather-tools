/**
 * 博客列表页（C 端公开）——2026-10-15 对齐掘金首页文章流
 * 分类/排序 tab 栏（sticky 吸顶）+ 双形态卡片（无封面纯文字 / 有封面左文右图）
 * + 无限滚动加载 + 右侧边栏（搜索 / 热门榜 TOP10 / 标签云）
 */
import { computed, defineComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { formatDate } from '@pkg/core'
import { Button, Empty, Input, Spin } from '@pkg/ui'
import LandingHeader from '@/components/landing/LandingHeader'
import {
  getBlogArticles,
  getBlogCategories,
  getBlogHotList,
  getBlogTagCloud,
  type BlogCategoryItem,
  type BlogTagItem,
  type BlogTagCloudItem,
} from '@/api/blog'
import type { BlogArticleSummary } from '@/api/blog'
import { blogCategoryName } from '@/constants/blog'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '文章',
  icon: 'notebook-and-pen',
  requiresAuth: false,
  hideInMenu: true,
  purePage: true,
  description: '攒点工具官方博客：产品动态、使用教程与资源榜单解读。',
  keywords: ['博客', '文章', '攒点工具', 'zandian', '网盘资源'],
}

/** tab 定义：推荐/最新/热门 + 动态分类 tab */
const SORT_TABS = [
  { key: '', labelKey: 'blog.list.tabRecommend' },
  { key: 'new', labelKey: 'blog.list.tabNew' },
  { key: 'hot', labelKey: 'blog.list.tabHot' },
]

const PAGE_SIZE = 10

export default defineComponent({
  name: 'BlogList',
  setup() {
    const { t } = useI18n()
    const router = useRouter()

    // ---- 文章流状态 ----
    const records = ref<BlogArticleSummary[]>([])
    const total = ref(0)
    const current = ref(1)
    const loading = ref(false)
    const loadError = ref(false)
    const inited = ref(false)

    // ---- 筛选状态（掘金 tab 栏：推荐/最新/热门/分类 + 标签/搜索叠加） ----
    const activeSort = ref('') // ''=推荐（时间倒序，与最新同源，保留掘金 tab 形态）
    const activeCategory = ref('')
    const activeTagId = ref('')
    const keyword = ref('')
    const keywordActive = ref('')

    // ---- 右侧栏数据 ----
    const categories = ref<BlogCategoryItem[]>([])
    const tagCloud = ref<BlogTagCloudItem[]>([])
    const hotList = ref<Array<{ id: string; title: string; readCount: number; likeCount: number }>>([])

    const hasMore = computed(() => records.value.length < total.value)

    /** 当前生效的 tab key（sort 或分类），供吸顶 tab 高亮 */
    const activeTabKey = computed(() => (activeCategory.value ? `cat:${activeCategory.value}` : activeSort.value))

    // ---- 数据加载：文章流分页（reset=重头加载，否则追加下一页） ----
    const loadPage = async (reset: boolean) => {
      if (loading.value) return
      loading.value = true
      loadError.value = false
      try {
        const res = await getBlogArticles({
          current: reset ? 1 : current.value + 1,
          size: PAGE_SIZE,
          keyword: keywordActive.value || undefined,
          category: activeCategory.value || undefined,
          tagId: activeTagId.value || undefined,
          sort: (activeSort.value === 'hot' ? 'hot' : activeSort.value === 'new' ? 'new' : undefined) as
            | 'hot'
            | 'new'
            | undefined,
        })
        if (!res?.isSuccess()) {
          loadError.value = true
          return
        }
        const data = res.getData()
        if (!data) {
          loadError.value = true
          return
        }
        records.value = reset ? data.records : [...records.value, ...data.records]
        total.value = data.total
        current.value = data.current
        inited.value = true
      } finally {
        loading.value = false
      }
    }

    const resetAndLoad = () => {
      current.value = 1
      pageRef.value?.scrollTo({ top: 0 })
      void loadPage(true)
    }

    const pageRef = ref<HTMLElement | null>(null)

    /** 滚动距底 <400px 自动加载下一页（无限滚动；全站 html overflow hidden，滚在页面容器上） */
    const onPageScroll = () => {
      const page = pageRef.value
      if (!page || !inited.value || loading.value || !hasMore.value) return
      const scrollBottom = page.scrollHeight - page.clientHeight - page.scrollTop
      if (scrollBottom < 400) void loadPage(false)
    }

    // ---- 交互：tab 切换 / 标签 / 搜索 / 打开详情 ----
    const switchTab = (key: string) => {
      if (activeTabKey.value === key && !activeTagId.value && !keywordActive.value) return
      if (key.startsWith('cat:')) {
        activeCategory.value = key.slice(4)
        activeSort.value = ''
      } else {
        activeSort.value = key
        activeCategory.value = ''
      }
      resetAndLoad()
    }

    const toggleTag = (tag: BlogTagItem) => {
      activeTagId.value = activeTagId.value === tag.id ? '' : tag.id
      resetAndLoad()
    }

    const submitSearch = () => {
      keywordActive.value = keyword.value.trim()
      resetAndLoad()
    }

    const clearSearch = () => {
      keyword.value = ''
      if (!keywordActive.value) return
      keywordActive.value = ''
      resetAndLoad()
    }

    const openDetail = (id: string) => {
      router.push(`/blog/detail/${id}`)
    }

    // ---- 生命周期：首屏加载 + 右侧栏辅助数据 + 滚动监听 ----
    onMounted(async () => {
      void loadPage(true)
      // 滚动监听属于列表核心交互，必须在 await 之前绑定：辅助接口失败/挂起时
      // 无限滚动仍可用，且 onBeforeUnmount 能对称移除，避免卸载后补绑造成泄漏。
      pageRef.value?.addEventListener('scroll', onPageScroll, { passive: true })
      const [cats, tags, hot] = await Promise.all([getBlogCategories(), getBlogTagCloud({ limit: 30 }), getBlogHotList(10)])
      if (cats?.isSuccess()) categories.value = cats.getData() ?? []
      if (tags?.isSuccess()) tagCloud.value = tags.getData() ?? []
      if (hot?.isSuccess()) hotList.value = hot.getData() ?? []
    })
    onBeforeUnmount(() => pageRef.value?.removeEventListener('scroll', onPageScroll))

    // ---- 渲染辅助 / 主渲染 ----
    /** 卡片 meta 行：作者 · 时间 · 分类 · 标签 · 阅读 · 点赞 · 评论 */
    const renderMeta = (item: BlogArticleSummary) => (
      <div class="blog-card__meta">
        <span class="blog-card__meta-author">{item.authorName}</span>
        <span class="blog-card__meta-dot">·</span>
        <span>{formatDate(item.publishedAt ?? '', 'MM-DD')}</span>
        {item.category ? (
          <>
            <span class="blog-card__meta-dot">·</span>
            <span class="blog-card__meta-cat">{blogCategoryName(item.category)}</span>
          </>
        ) : null}
        {(item.tags ?? []).slice(0, 2).map((t) => (
          <span key={t.id} class="blog-card__meta-tag">
            {t.name}
          </span>
        ))}
        <span class="blog-card__meta-dot">·</span>
        <span>{t('blog.list.reads', { n: item.readCount })}</span>
        <span class="blog-card__meta-dot">·</span>
        <span>{t('blog.list.likes', { n: item.likeCount ?? 0 })}</span>
        <span class="blog-card__meta-dot">·</span>
        <span>{t('blog.list.comments', { n: item.commentCount ?? 0 })}</span>
      </div>
    )

    return () => (
      <div ref={pageRef} class="blog-page">
        <LandingHeader />
        <main class="blog-page__main">
          {/* tab 栏：sticky 吸顶（对齐掘金） */}
          <div class="blog-tabs">
            <div class="blog-tabs__inner">
              {SORT_TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  class={['blog-tabs__item', activeTabKey.value === tab.key && 'blog-tabs__item--active']}
                  onClick={() => switchTab(tab.key)}
                >
                  {t(tab.labelKey)}
                </button>
              ))}
              {categories.value.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  class={['blog-tabs__item', activeTabKey.value === `cat:${c.key}` && 'blog-tabs__item--active']}
                  onClick={() => switchTab(`cat:${c.key}`)}
                >
                  {c.name}
                </button>
              ))}
              {activeTagId.value && (
                <button type="button" class="blog-tabs__item blog-tabs__item--tag" onClick={() => toggleTag({ id: activeTagId.value, name: '' })}>
                  {t('blog.list.filterTag')}
                </button>
              )}
              {keywordActive.value && (
                <button type="button" class="blog-tabs__item blog-tabs__item--tag" onClick={clearSearch}>
                  {t('blog.list.searchTag', { n: keywordActive.value })}
                </button>
              )}
            </div>
          </div>

          <div class="blog-layout">
            {/* 左：文章流 */}
            <section class="blog-feed">
              {loading.value && records.value.length === 0 ? (
                <div class="blog-feed__state">
                  <Spin />
                </div>
              ) : loadError.value && records.value.length === 0 ? (
                <div class="blog-feed__state">
                  <Empty description={t('blog.list.loadFail')} />
                  <Button type="primary" onClick={() => loadPage(true)}>
                    {t('blog.list.retry')}
                  </Button>
                </div>
              ) : inited.value && records.value.length === 0 ? (
                <div class="blog-feed__state">
                  <Empty description={t('blog.list.noArticles')} />
                </div>
              ) : (
                <div class="blog-feed__list">
                  {records.value.map((item) => (
                    <article key={item.id} class="blog-card" onClick={() => openDetail(item.id)}>
                      <div class="blog-card__body">
                        <h2 class="blog-card__title">{item.title}</h2>
                        <p class="blog-card__summary">{item.summary}</p>
                        {renderMeta(item)}
                      </div>
                      {item.coverUrl ? (
                        <div class="blog-card__cover">
                          <img class="blog-card__cover-img" src={item.coverUrl} alt={item.title} loading="lazy" />
                        </div>
                      ) : null}
                    </article>
                  ))}
                </div>
              )}

              {loading.value && records.value.length > 0 && (
                <div class="blog-feed__state blog-feed__state--loading">
                  <Spin size="small" />
                  <span>{t('blog.list.loading')}</span>
                </div>
              )}
              {!loading.value && inited.value && total.value > 0 && !hasMore.value && (
                <div class="blog-feed__state blog-feed__state--end">{t('blog.list.end')}</div>
              )}
            </section>

            {/* 右：边栏（搜索 / 热门榜 / 标签云） */}
            <aside class="blog-aside">
              <div class="blog-aside__card">
                <Input.Search
                  placeholder={t('blog.list.searchPlaceholder')}
                  v-model={keyword.value}
                  allowClear
                  onSearch={submitSearch}
                  onClear={clearSearch}
                />
              </div>

              <div class="blog-aside__card">
                <div class="blog-aside__card-title">{t('blog.list.hotArticles')}</div>
                {hotList.value.length === 0 ? (
                  <div class="blog-aside__empty">{t('blog.list.noHot')}</div>
                ) : (
                  <ol class="blog-hot">
                    {hotList.value.map((h, i) => (
                      <li key={h.id} class="blog-hot__item" onClick={() => openDetail(h.id)}>
                        <span class={['blog-hot__rank', i < 3 && 'blog-hot__rank--top']}>{i + 1}</span>
                        <span class="blog-hot__title">{h.title}</span>
                        <span class="blog-hot__count">{t('blog.list.reads', { n: h.readCount })}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              <div class="blog-aside__card">
                <div class="blog-aside__card-title">{t('blog.list.tagCloud')}</div>
                <div class="blog-tags">
                  {tagCloud.value.length === 0 ? (
                    <div class="blog-aside__empty">{t('blog.list.noTags')}</div>
                  ) : (
                    tagCloud.value.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        class={['blog-tags__item', activeTagId.value === t.id && 'blog-tags__item--active']}
                        onClick={() => toggleTag(t)}
                      >
                        {t.name}
                        <span class="blog-tags__count">{t.articleCount}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </aside>
          </div>
        </main>
      </div>
    )
  }
})
