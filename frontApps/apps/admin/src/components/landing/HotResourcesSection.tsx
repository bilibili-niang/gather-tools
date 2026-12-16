import { defineComponent, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { listItems, type ShareItemCard } from '@/api/share'
import WorkCardItem from '@/views/share/home/components/WorkCardItem'
import './HotResourcesSection.scss'

const HOT_SIZE = 8

/**
 * 落地页随机作品区：调作品聚合接口 sort=random + matchedOnly，每次访问随机取 N 部
 * 已正确匹配外部源的作品（滤掉 t: 未匹配标题占位），复用新首页的作品卡 WorkCardItem，
 * 点击进新作品详情页 /share/work/:workId（不再进旧 /share/detail/:id）。
 * 三态：骨架屏（加载）/ 网格（有数据）/ 空态文案（接口空或失败）
 */
export default defineComponent({
  name: 'HotResourcesSection',
  setup() {
    const { t } = useI18n()
    const router = useRouter()
    const list = ref<ShareItemCard[]>([])
    const loading = ref(true)

    onMounted(async () => {
      // 作品粒度 + 随机 + 只出已匹配作品；WorkCardItem 内部按 workId 跳新详情页
      const res = await listItems({ current: 1, size: HOT_SIZE, sort: 'random', matchedOnly: true })
      if (res?.isSuccess()) {
        list.value = res.getData()?.records ?? []
      }
      loading.value = false
    })

    return () => (
      <section class="hot-resources-section" id="resources">
        <div class="hot-resources-section__inner">
          <div class="hot-resources-section__header" data-animate="fade-up">
            <h2 class="hot-resources-section__title">{t('sharePublic.landing.hotTitle')}</h2>
            <p class="hot-resources-section__desc">{t('sharePublic.landing.hotDesc')}</p>
          </div>

          {loading.value ? (
            <div class="hot-resources-section__grid" aria-busy="true">
              {Array.from({ length: HOT_SIZE }, (_, i) => (
                <div key={i} class="hot-resources-section__skeleton" />
              ))}
            </div>
          ) : list.value.length > 0 ? (
            <div class="hot-resources-section__grid">
              {/* 作品卡直接作为 grid item（与 share-home 同构）：包一层 div 会停下
                  blockification，卡片壳保持 inline 导致 aspect-ratio 失效、卡片塌高。
                  WorkCardItem 内部按 workId 跳新作品详情页 /share/work/:workId */}
              {list.value.map((work) => (
                <WorkCardItem
                  key={work.workId || work.id}
                  work={work}
                />
              ))}
            </div>
          ) : (
            <p class="hot-resources-section__empty">{t('sharePublic.landing.hotEmpty')}</p>
          )}

          {list.value.length > 0 && (
            <div class="hot-resources-section__more">
              <button
                class="hot-resources-section__more-btn"
                onClick={() => router.push('/share/home')}
              >
                {t('sharePublic.landing.viewAll')}
              </button>
            </div>
          )}
        </div>
      </section>
    )
  }
})
