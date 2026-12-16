import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { bridgeT } from '@pkg/utils'
import { Empty, Pagination, Spin, Tag } from '@pkg/ui'
import { usePanCrawlStore } from '@/store/pan-crawl'
import { PLATFORM_TAG_LABEL, platformText } from '@/constants/share'
import type { PanCrawlTaskProgress } from '@/api/pan-crawl'

/** 空态文案透出去重语义：提取了但全与库内重复时，不再笼统说「未命中」（2026-10-09） */
// 入参放宽 null：store.currentProgress 为 PanCrawlTaskProgress | null，函数体走可选链无空值风险
const emptyResultText = (progress?: PanCrawlTaskProgress | null): string => {
  const extracted = progress?.extractedCount ?? 0
  const duplicate = progress?.duplicateCount ?? 0
  if (extracted > 0 && duplicate > 0) {
    return bridgeT('shareAdmin.crawl.extractedSummary', { extracted, duplicate })
  }
  return bridgeT('shareAdmin.crawl.emptyResult')
}

export default defineComponent({
  name: 'ResourceTable',
  setup() {
    const { t } = useI18n()
    const store = usePanCrawlStore()

    const changePage = (current: number) => {
      void store.changeResourcePage(current)
    }

    return () => (
      <section class="pan-crawl-panel pan-crawl-resource-table">
        <div class="pan-crawl-panel__heading">
          <div>
            <h3>{t('shareAdmin.crawl.results')}</h3>
            <p class="pan-crawl-muted">
              {store.currentTaskId
                ? t('shareAdmin.crawl.resultsTotal', { n: store.resourceTotal })
                : t('shareAdmin.crawl.resultsPick')}
            </p>
          </div>
        </div>
        <Spin spinning={store.resourceListLoading}>
          {!store.currentTaskId ? (
            <Empty description={t('shareAdmin.crawl.selectTaskResult')} />
          ) : store.resources.length === 0 ? (
            <Empty
              description={
                store.currentProgress?.status === 'pending'
                  ? t('shareAdmin.crawl.emptyPending')
                  : emptyResultText(store.currentProgress)
              }
            />
          ) : (
            <div class="pan-crawl-resource-list">
              {store.resources.map(item => (
                <article key={item.id} class="pan-crawl-resource-item">
                  <div class="pan-crawl-resource-item__main">
                    <strong>{item.title}</strong>
                    {item.searchQuery && <span>{t('shareAdmin.crawl.searchQuery', { q: item.searchQuery })}</span>}
                  </div>
                  <Tag color={PLATFORM_TAG_LABEL[item.platform]?.color || 'default'}>
                    {platformText(item.platform, t)}
                  </Tag>
                  <a href={item.url} target="_blank" rel="noreferrer">{t('shareAdmin.crawl.openLink')}</a>
                </article>
              ))}
            </div>
          )}
        </Spin>
        {store.currentTaskId && store.resourceTotal > store.resourceSize && (
          <Pagination
            class="pan-crawl-resource-list__pagination"
            current={store.resourceCurrent}
            pageSize={store.resourceSize}
            total={store.resourceTotal}
            size="small"
            simple
            onChange={changePage}
          />
        )}
      </section>
    )
  }
})
