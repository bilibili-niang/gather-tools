/**
 * ShareItemCard - 资源广场作品卡（2026-10-14 小程序端）
 * 海报 + 标题/年份/评分 + 平台/大小/版本数/链接状态徽章；点击进入作品页
 */
import { computed, defineComponent, PropType } from 'vue'
import { Text, View } from '@tarojs/components'
import { PLATFORM_LABELS, LINK_STATUS_LABEL, shareImageUrl, formatBytes, type ShareItemCard as IWorkCard } from '../../../api/share'
import './index.scss'

export default defineComponent({
  name: 'ShareItemCard',
  props: {
    work: { type: Object as PropType<IWorkCard>, required: true }
  },
  emits: ['tap'],
  setup(props, { emit }) {
    const poster = computed(() => shareImageUrl(props.work.posterPath, 'w300'))
    const platformLabel = computed(() => PLATFORM_LABELS[props.work.platform] ?? props.work.platform)
    const linkStatus = computed(() => LINK_STATUS_LABEL[props.work.linkStatus] ?? LINK_STATUS_LABEL[0])
    const kindLabel = computed(() => (props.work.kind === 'tv' ? '剧集' : props.work.kind === 'movie' ? '电影' : props.work.kind))

    const onTap = () => emit('tap', props.work)

    return () => (
      <View class="share-item-card" onClick={onTap}>
        <image
          class="share-item-card__poster"
          src={poster.value || ''}
          mode="aspectFill"
          lazyLoad
        >
        </image>
        <View class="share-item-card__body">
          <View class="share-item-card__title-row">
            <Text class="share-item-card__title">{props.work.title}</Text>
          </View>
          <View class="share-item-card__meta">
            <Text class="share-item-card__meta-item">{props.work.year || ''}</Text>
            {props.work.rating ? <Text class="share-item-card__rating">{props.work.rating.toFixed(1)} 分</Text> : null}
            <Text class="share-item-card__meta-item">{kindLabel.value}</Text>
          </View>
          <View class="share-item-card__meta">
            <Text class="share-item-card__meta-item">{platformLabel.value}</Text>
            {props.work.totalSize ? <Text class="share-item-card__meta-item">{formatBytes(props.work.totalSize)}</Text> : null}
            <Text class="share-item-card__meta-item">{props.work.versionCount} 个版本</Text>
          </View>
          <View class="share-item-card__badges">
            <Text class={`share-item-card__badge share-item-card__badge--${linkStatus.value.type}`}>{linkStatus.value.label}</Text>
            {props.work.hasExtractCode ? <Text class="share-item-card__badge">有提取码</Text> : null}
          </View>
        </View>
      </View>
    )
  }
})
