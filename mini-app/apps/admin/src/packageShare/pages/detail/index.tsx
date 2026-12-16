/**
 * 资源详情（packageShare/pages/detail，2026-10-14 小程序端）
 * ?id=<shareId>：海报 + TMDB 元数据 + 文件树 + 复制提取码/链接 + 侵权投诉（免登录）
 */
import { computed, defineComponent, ref } from 'vue'
import { useRouter } from '@tarojs/taro'
import { BasePage } from '@pkg/core'
import Taro from '@tarojs/taro'
import {
  getShareDetail,
  submitShareReport,
  PLATFORM_LABELS,
  LINK_STATUS_LABEL,
  shareImageUrl,
  formatBytes,
  type FileTreeNode,
  type ShareDetail
} from '../../../api/share'
import FileTree from '../../components/file-tree'
import './style.scss'

definePageConfig({
  navigationStyle: 'custom'
})

export default defineComponent({
  name: 'ShareDetailPage',
  setup() {
    const router = useRouter()
    const shareId = router.params.id || ''

    const detail = ref<ShareDetail | null>(null)
    const loading = ref(true)
    const showReport = ref(false)
    const reason = ref('')
    const contact = ref('')
    const submitting = ref(false)

    const poster = computed(() => {
      const p = detail.value?.tmdbMeta?.posterPath || detail.value?.posterPath
      return shareImageUrl(p, 'w300')
    })
    const meta = computed(() => detail.value?.tmdbMeta)
    const linkStatus = computed(() => LINK_STATUS_LABEL[detail.value?.linkStatus ?? 0] ?? LINK_STATUS_LABEL[0])

    const copy = async (text: string, tip: string) => {
      await Taro.setClipboardData({ data: text })
      Taro.showToast({ title: tip, icon: 'none' })
    }
    const copyExtractCode = () => detail.value?.extractCode && copy(detail.value.extractCode, '提取码已复制')
    const copyLink = () => detail.value?.url && copy(detail.value.url, '链接已复制，请到网盘 App 打开')

    const goSquare = () => {
      const kw = detail.value?.tmdbMeta?.title || detail.value?.title || ''
      Taro.navigateTo({ url: `/packageShare/pages/square/index?keyword=${encodeURIComponent(kw)}` })
    }

    const submitReport = async () => {
      const text = reason.value.trim()
      if (text.length < 10) {
        Taro.showToast({ title: '投诉说明至少 10 个字', icon: 'none' })
        return
      }
      submitting.value = true
      try {
        const res = await submitShareReport({
          reportShareId: shareId,
          reportType: 'infringement',
          reason: text,
          contact: contact.value.trim() || undefined
        })
        if (res?.success) {
          Taro.showToast({ title: '投诉已提交', icon: 'success' })
          showReport.value = false
          reason.value = ''
          contact.value = ''
        } else {
          Taro.showToast({ title: res?.msg || '提交失败', icon: 'none' })
        }
      } finally {
        submitting.value = false
      }
    }

    const init = async () => {
      loading.value = true
      try {
        const res = await getShareDetail(shareId)
        if (res?.success) {
          detail.value = res.data
        } else {
          Taro.showToast({ title: res?.msg || '加载失败', icon: 'none' })
        }
      } finally {
        loading.value = false
      }
    }
    void init()

    return () => {
      const d = detail.value
      return (
        <BasePage navigator={{ title: d?.title || '资源详情' }}>
          <View class="share-detail">
            {loading.value && !d ? (
              <View class="share-detail__tip">加载中…</View>
            ) : !d ? (
              <View class="share-detail__tip">资源不存在或已下架</View>
            ) : (
              <>
                <View class="share-detail__head">
                  <image class="share-detail__poster" src={poster.value || ''} mode="aspectFill" lazyLoad />
                  <View class="share-detail__head-body">
                    <View class="share-detail__title">{d.displayTitle || meta.value?.title || d.title}</View>
                    <View class="share-detail__meta">
                      {meta.value?.year ? <Text class="share-detail__meta-item">{meta.value.year}</Text> : null}
                      {meta.value?.voteAverage ? <Text class="share-detail__rating">{meta.value.voteAverage.toFixed(1)} 分</Text> : null}
                      <Text class="share-detail__meta-item">{PLATFORM_LABELS[d.platform] ?? d.platform}</Text>
                    </View>
                    {meta.value?.genres?.length ? (
                      <View class="share-detail__meta">
                        {meta.value.genres.slice(0, 4).map(g => (
                          <Text key={g} class="share-detail__genre">{g}</Text>
                        ))}
                      </View>
                    ) : null}
                    <View class="share-detail__meta">
                      <Text class={`share-detail__status share-detail__status--${linkStatus.value.type}`}>{linkStatus.value.label}</Text>
                      <Text class="share-detail__meta-item">{d.viewCount} 次浏览</Text>
                    </View>
                  </View>
                </View>

                {meta.value?.overview ? (
                  <View class="share-detail__card">
                    <View class="share-detail__section-title">简介</View>
                    <View class="share-detail__overview">{meta.value.overview}</View>
                  </View>
                ) : null}

                <View class="share-detail__card">
                  <View class="share-detail__section-title">资源信息</View>
                  <View class="share-detail__row">
                    <Text class="share-detail__label">提取码</Text>
                    <Text
                      class={['share-detail__value', d.extractCode && 'share-detail__value--copy']}
                      onClick={copyExtractCode}
                    >
                      {d.extractCode || '免码'}{d.extractCode ? '（点击复制）' : ''}
                    </Text>
                  </View>
                  <View class="share-detail__row">
                    <Text class="share-detail__label">资源大小</Text>
                    <Text class="share-detail__value">{formatBytes(d.fileTree?.totalSize)}</Text>
                  </View>
                  <View class="share-detail__row">
                    <Text class="share-detail__label">文件数量</Text>
                    <Text class="share-detail__value">{d.fileTree?.fileCount ?? '-'} 个</Text>
                  </View>
                  <View class="share-detail__actions">
                    <View class="share-detail__btn share-detail__btn--primary" onClick={copyLink}>
                      复制网盘链接
                    </View>
                    <View class="share-detail__btn" onClick={goSquare}>
                      搜索相关版本
                    </View>
                  </View>
                </View>

                <View class="share-detail__card">
                  <View class="share-detail__section-title">文件列表</View>
                  <FileTree node={(d.fileTree?.tree as FileTreeNode) ?? null} />
                </View>

                <View class="share-detail__report-entry" onClick={() => (showReport.value = true)}>
                  侵权投诉
                </View>

                {showReport.value ? (
                  <View class="share-detail__mask" onClick={() => (showReport.value = false)}>
                    <View class="share-detail__report" onClick={(e: any) => e.stopPropagation()}>
                      <View class="share-detail__section-title">侵权投诉</View>
                      <textarea
                        class="share-detail__report-textarea"
                        value={reason.value}
                        maxlength={500}
                        placeholder="请描述侵权情况（10~500 字）"
                        onInput={(e: any) => (reason.value = e.detail.value)}
                      />
                      <input
                        class="share-detail__report-input"
                        value={contact.value}
                        maxlength={100}
                        placeholder="联系方式（选填）"
                        onInput={(e: any) => (contact.value = e.detail.value)}
                      />
                      <View class="share-detail__report-actions">
                        <View class="share-detail__btn" onClick={() => (showReport.value = false)}>取消</View>
                        <View
                          class={['share-detail__btn', 'share-detail__btn--primary', submitting.value && 'share-detail__btn--disabled']}
                          onClick={submitReport}
                        >
                          {submitting.value ? '提交中…' : '提交投诉'}
                        </View>
                      </View>
                    </View>
                  </View>
                ) : null}
              </>
            )}
          </View>
        </BasePage>
      )
    }
  }
})
