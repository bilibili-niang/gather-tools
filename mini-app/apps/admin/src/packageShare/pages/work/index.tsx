/**
 * 作品页（packageShare/pages/work，2026-10-14 小程序端）
 * ?key=<groupKey>：版本横滑卡（选中式）+ 资源明细 + 复制提取码/链接 + 懒加载文件树
 * 对齐前端 /share/work 选中式交互；小程序无法直接打开外部浏览器，复制后引导去网盘 App
 */
import { computed, defineComponent, ref } from 'vue'
import { useRouter } from '@tarojs/taro'
import { BasePage } from '@pkg/core'
import Taro from '@tarojs/taro'
import {
  getItemVersions,
  getShareDetail,
  reportShareView,
  PLATFORM_LABELS,
  LINK_STATUS_LABEL,
  shareImageUrl,
  formatBytes,
  type FileTreeNode,
  type ShareItemVersion,
  type ShareItemVersions
} from '../../../api/share'
import FileTree from '../../components/file-tree'
import './style.scss'

definePageConfig({
  navigationStyle: 'custom'
})

export default defineComponent({
  name: 'ShareWorkPage',
  setup() {
    const router = useRouter()
    const groupKey = decodeURIComponent(router.params.key || '')

    const data = ref<ShareItemVersions | null>(null)
    const versions = ref<ShareItemVersion[]>([])
    const selected = ref<ShareItemVersion | null>(null)
    const loading = ref(true)

    const fileTree = ref<FileTreeNode | null>(null)
    const treeLoading = ref(false)
    const treeLoadedId = ref('')

    const poster = computed(() => shareImageUrl(data.value?.posterPath, 'w300'))
    const linkStatus = computed(() => LINK_STATUS_LABEL[selected.value?.linkStatus ?? 0] ?? LINK_STATUS_LABEL[0])
    const yearLabel = computed(() => {
      const y = data.value?.year
      const s = data.value?.seasonNumber
      if (!s) return y ? String(y) : ''
      return y ? `${y} · 第 ${s} 季` : `第 ${s} 季`
    })

    const loadTree = async (version: ShareItemVersion) => {
      if (treeLoadedId.value === version.id) return
      treeLoading.value = true
      treeLoadedId.value = version.id
      try {
        const res = await getShareDetail(version.id)
        if (res?.success) {
          fileTree.value = res.data.fileTree?.tree ?? null
          void reportShareView(version.id)
        }
      } finally {
        treeLoading.value = false
      }
    }

    const select = (version: ShareItemVersion) => {
      selected.value = version
      fileTree.value = null
      void loadTree(version)
    }

    const copy = async (text: string, tip: string) => {
      await Taro.setClipboardData({ data: text })
      Taro.showToast({ title: tip, icon: 'none' })
    }

    const copyExtractCode = () => {
      const code = selected.value?.extractCode
      if (!code) return
      void copy(code, '提取码已复制')
    }

    const copyLink = async () => {
      const url = selected.value?.url
      if (!url) return
      await copy(url, '链接已复制，请到网盘 App 打开')
    }

    const goDetail = () => {
      if (selected.value) {
        Taro.navigateTo({ url: `/packageShare/pages/detail/index?id=${selected.value.id}` })
      }
    }

    const init = async () => {
      loading.value = true
      try {
        const res = await getItemVersions(groupKey)
        if (!res?.success) {
          Taro.showToast({ title: res?.msg || '加载失败', icon: 'none' })
          return
        }
        data.value = res.data
        versions.value = res.data.versions
        if (versions.value.length) select(versions.value[0])
      } finally {
        loading.value = false
      }
    }
    void init()

    return () => {
      const d = data.value
      return (
        <BasePage navigator={{ title: d?.title || '作品详情' }}>
          <View class="share-work">
            {loading.value && !d ? (
              <View class="share-work__tip">加载中…</View>
            ) : !d ? (
              <View class="share-work__tip">作品不存在或已下架</View>
            ) : (
              <>
                {/* 头部：海报 + 元信息 */}
                <View class="share-work__head">
                  <image class="share-work__poster" src={poster.value || ''} mode="aspectFill" lazyLoad />
                  <View class="share-work__head-body">
                    <View class="share-work__title">{d.title}</View>
                    <View class="share-work__meta">
                      {yearLabel.value ? <Text class="share-work__meta-item">{yearLabel.value}</Text> : null}
                      {d.rating ? <Text class="share-work__rating">{d.rating.toFixed(1)} 分</Text> : null}
                    </View>
                    {d.overview ? <View class="share-work__overview">{d.overview}</View> : null}
                  </View>
                </View>

                {/* 版本横滑卡（选中式） */}
                <View class="share-work__section-title">资源版本（{versions.value.length}）</View>
                <scroll-view class="share-work__versions" scrollX enhanced showScrollbar={false}>
                  <View class="share-work__versions-inner">
                    {versions.value.map(v => {
                      const st = LINK_STATUS_LABEL[v.linkStatus] ?? LINK_STATUS_LABEL[0]
                      const active = selected.value?.id === v.id
                      return (
                        <View
                          key={v.id}
                          class={['share-work__version', active && 'share-work__version--active']}
                          onClick={() => select(v)}
                        >
                          <View class="share-work__version-platform">{PLATFORM_LABELS[v.platform] ?? v.platform}</View>
                          <View class={['share-work__version-status', `share-work__version-status--${st.type}`]}>{st.label}</View>
                          <View class="share-work__version-meta">{v.hasExtractCode ? '有码' : '免码'}</View>
                          <View class="share-work__version-meta">{v.fileCount ?? '-'} 个文件</View>
                        </View>
                      )
                    })}
                  </View>
                </scroll-view>

                {/* 选中版本明细 */}
                {selected.value ? (
                  <View class="share-work__detail">
                    <View class="share-work__section-title">资源明细</View>
                    <View class="share-work__detail-card">
                      <View class="share-work__detail-row">
                        <Text class="share-work__detail-label">网盘平台</Text>
                        <Text class="share-work__detail-value">{PLATFORM_LABELS[selected.value.platform] ?? selected.value.platform}</Text>
                      </View>
                      <View class="share-work__detail-row">
                        <Text class="share-work__detail-label">链接状态</Text>
                        <Text class={`share-work__version-status--${linkStatus.value.type}`}>{linkStatus.value.label}</Text>
                      </View>
                      <View class="share-work__detail-row">
                        <Text class="share-work__detail-label">提取码</Text>
                        <Text
                          class={['share-work__detail-value', selected.value.extractCode && 'share-work__detail-copy']}
                          onClick={copyExtractCode}
                        >
                          {selected.value.extractCode || '免码'}{selected.value.extractCode ? '（点击复制）' : ''}
                        </Text>
                      </View>
                      <View class="share-work__detail-row">
                        <Text class="share-work__detail-label">收录时间</Text>
                        <Text class="share-work__detail-value">{(selected.value.createdAt || '').slice(0, 10)}</Text>
                      </View>
                      <View class="share-work__actions">
                        <View
                          class={['share-work__btn', 'share-work__btn--primary', !selected.value.url && 'share-work__btn--disabled']}
                          onClick={copyLink}
                        >
                          复制网盘链接
                        </View>
                        <View class="share-work__btn" onClick={goDetail}>
                          查看资源详情
                        </View>
                      </View>
                      <View class="share-work__hint">复制链接后打开对应网盘 App 即可转存（小程序无法直接跳转外部链接）</View>
                    </View>
                  </View>
                ) : null}

                {/* 文件树（选中版本懒加载） */}
                <View class="share-work__section-title">文件列表</View>
                <View class="share-work__tree">
                  <FileTree node={fileTree.value} loading={treeLoading.value} />
                </View>
              </>
            )}
          </View>
        </BasePage>
      )
    }
  }
})
