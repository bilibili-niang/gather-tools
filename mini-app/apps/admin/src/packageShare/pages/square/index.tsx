/**
 * 资源广场（packageShare/pages/square，2026-10-14 小程序端）
 * 搜索 + 平台筛选 + 作品卡列表 + 触底分页；对齐前端 /share/home 主链路
 */
import { defineComponent, ref } from 'vue'
import { useDidShow, useRouter } from '@tarojs/taro'
import { Input } from '@tarojs/components'
import { BasePage } from '@pkg/core'
import Taro from '@tarojs/taro'
import {
  listSquareItems,
  listSquarePlatforms,
  PLATFORM_LABELS,
  type ShareItemCard as IWorkCard,
  type SharePlatformOption
} from '../../../api/share'
import ShareItemCard from '../../components/share-item-card'
import './style.scss'

const PAGE_SIZE = 20

definePageConfig({
  navigationStyle: 'custom'
})

export default defineComponent({
  name: 'ShareSquarePage',
  setup() {
    // 支持外部携带关键词进入（详情页「搜索相关版本」）
    const keyword = ref(decodeURIComponent(useRouter().params.keyword || ''))
    const platform = ref('')
    const platforms = ref<SharePlatformOption[]>([])
    const list = ref<IWorkCard[]>([])
    const current = ref(1)
    const total = ref(0)
    const loading = ref(false)
    const inited = ref(false)

    const loadPlatforms = async () => {
      const res = await listSquarePlatforms()
      if (res?.success) {
        platforms.value = res.data.filter(p => p.platform !== 'MAGNET')
      }
    }

    /** 加载一页（首屏 reset=true）；追加模式失败回滚页码 */
    const loadPage = async (reset: boolean) => {
      if (loading.value) return
      loading.value = true
      const page = reset ? 1 : current.value + 1
      try {
        const res = await listSquareItems({
          current: page,
          size: PAGE_SIZE,
          keyword: keyword.value.trim() || undefined,
          platform: platform.value || undefined
        })
        if (!res?.success) {
          Taro.showToast({ title: res?.msg || '加载失败', icon: 'none' })
          return
        }
        list.value = reset ? res.data.records : [...list.value, ...res.data.records]
        current.value = res.data.current
        total.value = res.data.total
        inited.value = true
      } finally {
        loading.value = false
      }
    }

    const onSearch = () => loadPage(true)

    const onPlatformTap = (key: string) => {
      platform.value = platform.value === key ? '' : key
      loadPage(true)
    }

    const onCardTap = (work: IWorkCard) => {
      Taro.navigateTo({ url: `/packageShare/pages/work/index?key=${encodeURIComponent(work.groupKey)}` })
    }

    useDidShow(() => {
      if (!inited.value) {
        loadPlatforms()
        loadPage(true)
      }
    })

    return () => (
      <BasePage
        useScrollView
        navigator={{ title: '资源广场' }}
        scrollView={{
          onScrollToLower: () => {
            if (list.value.length < total.value) loadPage(false)
          }
        }}
      >
        <View class="share-square">
          <View class="share-square__search">
            <Input
              class="share-square__search-input"
              value={keyword.value}
              placeholder="搜索影视 / 资源名称"
              confirmType="search"
              onInput={(e: any) => (keyword.value = e.detail.value)}
              onConfirm={onSearch}
            />
            <View class="share-square__search-btn" onClick={onSearch}>搜索</View>
          </View>

          <scroll-view class="share-square__platforms" scrollX enhanced showScrollbar={false}>
            <View
              class={['share-square__platform', !platform.value && 'share-square__platform--active']}
              onClick={() => onPlatformTap('')}
            >
              全部
            </View>
            {platforms.value.map(p => (
              <View
                key={p.platform}
                class={['share-square__platform', platform.value === p.platform && 'share-square__platform--active']}
                onClick={() => onPlatformTap(p.platform)}
              >
                {PLATFORM_LABELS[p.platform] ?? p.platform}
              </View>
            ))}
          </scroll-view>

          <View class="share-square__list">
            {list.value.map(work => (
              <ShareItemCard work={work} onTap={onCardTap} />
            ))}
          </View>

          <View class="share-square__footer">
            {loading.value ? <Text>加载中…</Text> : list.value.length >= total.value && inited.value ? <Text>共 {total.value} 个作品，没有更多了</Text> : null}
            {!loading.value && inited.value && total.value === 0 ? <Text>没有找到相关资源，换个关键词试试</Text> : null}
          </View>
        </View>
      </BasePage>
    )
  }
})
