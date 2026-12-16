/**
 * MetaResultList - 影视搜索结果列表（手动匹配弹窗子组件）
 *
 * 2026-12-12 样式统一：卡片渲染委托给 MetaResultCard（detailed 态），
 * 本组件只保留列表编排、三态（loading/empty/error）与 toggle 转发。
 * metaResultKeyOf 从 MetaResultCard 重导出——WorkTmdbRematchModal 等仍从此处 import，
 * 保持对外契约不变（结果唯一键真源收敛到 MetaResultCard 一处）。
 */
import { defineComponent, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import type { TmdbSearchItem } from '@/api/share'
import MetaResultCard from '@/components/MetaResultCard'
import './index.scss'

/** 结果唯一键：来源 + 平台 ID（跨来源防 ID 撞选）；真源在 MetaResultCard，此处重导出保契约 */
export { metaResultKeyOf } from '@/components/MetaResultCard'

export default defineComponent({
  name: 'MetaResultList',
  props: {
    results: { type: Array as PropType<TmdbSearchItem[]>, required: true },
    selected: { type: Array as PropType<TmdbSearchItem[]>, required: true },
    loading: { type: Boolean, default: false },
    /** 来源搜索失败时的错误提示（优先于空态展示） */
    error: { type: String as PropType<string | null>, default: null }
  },
  emits: ['toggle'],
  setup(props, { emit }) {
    const { t } = useI18n()
    const orderOf = (item: TmdbSearchItem) =>
      props.selected.findIndex(
        s => `${s.source}:${s.externalId}` === `${item.source}:${item.externalId}`
      ) + 1

    return () => (
      <div class="meta-result-list">
        {props.loading && <div class="meta-result-list__hint">{t('shareAdmin.matchModal.searching')}</div>}
        {!props.loading && props.error && (
          <div class="meta-result-list__hint meta-result-list__hint--error">{props.error}</div>
        )}
        {!props.loading && !props.error && props.results.length === 0 && (
          <div class="meta-result-list__hint">{t('shareAdmin.matchModal.sourceEmpty')}</div>
        )}
        {props.results.map(item => (
          <MetaResultCard
            key={`${item.source}:${item.externalId}`}
            item={item}
            order={orderOf(item)}
            variant="detailed"
            onToggle={() => emit('toggle', item)}
          />
        ))}
      </div>
    )
  }
})
