/**
 * Share Search - 搜索页
 *
 * Story: 2.4-search-and-filter
 * R6 搜索升级：输入防抖 300ms 拉取搜索建议（同名去重，最多 10 条），点击直达详情；
 * 关键词匹配范围含 TMDB 外文原名（后端 originalTitle LIKE）。
 */

import { computed, defineComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from "vue-i18n";
import { Input, Spin, Empty, Button } from '@pkg/ui'
import { useRoute, useRouter } from 'vue-router'
import { useShareStore } from '@/store/share'
import { ResourceCard } from '@pkg/core'
import LandingHeader from '@/components/landing/LandingHeader'
import ShareLoadMore from '../components/LoadMore'
import { useSeenResources } from '@/composables/useSeenResources'
import { platformIconFor } from '@/constants/platformIcons'
import { suggestShares, type ShareSuggestItem } from '@/api/share'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: '搜索',
  hideInMenu: true,
  requiresAuth: false,
  purePage: true
}

export default defineComponent({
  name: 'ShareSearch',
  setup() {
    const { t } = useI18n();
    const route = useRoute()
    const router = useRouter()
    const store = useShareStore()
    const keyword = ref((route.query.keyword as string) || '')
    const hasSearched = ref(!!(route.query.keyword as string))
    const { has: isSeen } = useSeenResources()

    // R6 搜索建议（防抖 300ms）
    const suggestions = ref<ShareSuggestItem[]>([])
    let suggestTimer: ReturnType<typeof setTimeout> | undefined
    let blurTimer: ReturnType<typeof setTimeout> | undefined

    const loadSuggestions = async (kw: string) => {
      const res = await suggestShares(kw)
      if (res?.isSuccess()) suggestions.value = res.getData() ?? []
    }

    watch(keyword, (val) => {
      window.clearTimeout(suggestTimer)
      const kw = val.trim()
      if (!kw) {
        suggestions.value = []
        return
      }
      suggestTimer = setTimeout(() => void loadSuggestions(kw), 300)
    })

    onBeforeUnmount(() => {
      window.clearTimeout(suggestTimer)
      window.clearTimeout(blurTimer)
    })

    const loadData = async () => {
      if (!keyword.value.trim()) return
      await store.fetchList({
        keyword: keyword.value.trim(),
        current: 1,
        size: 50
      })
    }

    // 0922 T3.2：加载更多（追加模式，关键词不变）
    const hasMore = computed(() => store.list.length < store.total)
    const handleLoadMore = async () => {
      if (!keyword.value.trim()) return
      await store.appendList({ keyword: keyword.value.trim() })
    }

    onMounted(() => { if (hasSearched.value) loadData() })

    watch(() => route.query.keyword, (val) => {
      keyword.value = (val as string) || ''
      hasSearched.value = !!keyword.value
      if (hasSearched.value) loadData()
    })

    const handleSearch = () => {
      suggestions.value = []
      const kw = keyword.value.trim()
      if (!kw) return
      router.push({ path: '/share/search', query: { keyword: kw } })
    }

    // allowClear 清空：v-model 归零但路由 query 仍在，需同步退回无搜索态，
    // 否则结果区还挂着上次的关键词列表（watch route.query 不会因输入清空而触发）。
    // 用 watch 监听「非空→空」跃迁而非 change.target.value（antd × 点击时 target 是清除图标）。
    watch(keyword, (val, prev) => {
      if (!prev || val) return
      suggestions.value = []
      hasSearched.value = false
      store.list = []
      store.total = 0
      if (route.query.keyword) void router.replace({ path: '/share/search' })
    })

    /** mousedown（先于 blur）直达详情 */
    const goSuggest = (item: ShareSuggestItem) => {
      suggestions.value = []
      void router.push(`/share/detail/${item.id}`)
    }

    return () => (
      <div class="share-search">
        <LandingHeader />
        <div class="share-search__bar">
          <Input
            v-model={keyword.value}
            allowClear
            placeholder={t("sharePublic.search.placeholder")}
            size="large"
            onPressEnter={handleSearch}
            onFocus={() => window.clearTimeout(blurTimer)}
            onBlur={() => {
              blurTimer = setTimeout(() => { suggestions.value = [] }, 150)
            }}
          />
          {suggestions.value.length > 0 && (
            <ul class="share-search__suggest">
              {suggestions.value.map(item => (
                <li
                  key={item.id}
                  class="share-search__suggest-item"
                  // mousedown 先于 Input blur 触发，保证点击可达（vue JSX 事件键为 onMousedown）
                  onMousedown={() => goSuggest(item)}
                >
                  <span class="share-search__suggest-name">{item.displayTitle || item.title}</span>
                  <span class="share-search__suggest-meta">
                    {item.year ? `${t("sharePublic.card.work.yearN", { y: item.year })} · ` : ''}{item.platform}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {!hasSearched.value ? (
          <Empty description={t("sharePublic.search.emptyHint")} class="share-search__hint-empty" />
        ) : (
          <Spin spinning={store.loading}>
            {store.list.length === 0
              ? <Empty description={t("sharePublic.search.emptyResult", { keyword: keyword.value })} />
              : <>
                  <div class="share-search__count">{t("sharePublic.card.search.totalCount", { n: store.total })}</div>
                  <div class="share-search__grid">
                    {store.list.map(item => (
                      <ResourceCard
                        key={item.id}
                        item={item}
                        to={`/share/detail/${item.id}`}
                        seen={isSeen(item.id)}
                        platformIcon={platformIconFor(item.platform)}
                      />
                    ))}
                  </div>
                  <ShareLoadMore
                    loading={store.loading}
                    hasMore={hasMore.value}
                    onMore={handleLoadMore}
                  />
                </>}
          </Spin>
        )}
      </div>
    )
  }
})
