/**
 * 分享详情弹窗内容（页面私有组件）
 *
 * 信息架构（page-design 分桶）：
 * 头部主视觉（海报/标题/评分/标签/双状态徽章/meta + 链接检测结论与地址）
 * → 资源树（默认折叠）→ 影视信息 → 更多来源数据（调试溯源字段，默认折叠）
 * 遵循：style-writing（完整类名 / 全 CSS 变量 / 无行内样式）、语义色只表状态、反馈就近不弹 toast
 * 根类名带 admin- 前缀：避免与 C 端分享详情页的 .share-detail 全局样式撞车
 */
import { TMDB_SOURCE_LABEL } from '@/constants/share'
import { defineComponent, nextTick, onMounted, onUnmounted, ref, watch, type PropType } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button } from '@pkg/ui'
import { FileTree, type FileTreeNode } from '@pkg/core'
import { formatFileSize, tmdbImageUrl, writeClipboard } from '@pkg/utils'
import { formatDate } from '@pkg/core'
import {
  LINK_STATUS,
  SHARE_STATUS,
  SOURCE_TYPE_TAG_LABEL,
  PLATFORM_LABELS
} from '@/constants/share'
import './index.scss'

type ShareDetailRecord = Record<string, any>

/** 状态徽章语义档位（success/warning/danger/default，类名完整拼接 tone） */
const SHARE_STATUS_BADGE: Record<number, { labelKey: string; tone: string }> = {
  [SHARE_STATUS.ONLINE]: { labelKey: 'shareAdmin.viewer.statusOnline', tone: 'success' },
  [SHARE_STATUS.OFFLINE]: { labelKey: 'shareAdmin.viewer.statusOffline', tone: 'default' },
  [SHARE_STATUS.DELETED]: { labelKey: 'shareAdmin.deleted', tone: 'danger' }
}

const LINK_STATUS_BADGE: Record<number, { labelKey: string; tone: string }> = {
  [LINK_STATUS.UNCHECKED]: { labelKey: 'shareAdmin.viewer.linkUnchecked', tone: 'default' },
  [LINK_STATUS.VALID]: { labelKey: 'shareAdmin.viewer.linkValid', tone: 'success' },
  [LINK_STATUS.INVALID]: { labelKey: 'shareAdmin.viewer.linkInvalid', tone: 'danger' },
  [LINK_STATUS.ERROR]: { labelKey: 'shareAdmin.viewer.linkError', tone: 'warning' }
}

const formatTime = (value?: string | null) => (value ? formatDate(value) : '')

/** 评分保留 1 位小数（库内存原始精度，如 8.082） */
const formatRating = (value: unknown) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed.toFixed(1) : ''
}

/** 字节数 → 人类可读大小（统一走 @pkg/utils，未知/非法输入显示占位文案） */
const formatSize = (bytes: unknown, tr: (key: string) => string) => {
  const size = Number(bytes)
  if (!Number.isFinite(size) || size <= 0) return tr('shareAdmin.viewer.sizeUnknown')
  return formatFileSize(size)
}

/**
 * 剥离 linkCheckReason 内的 [key:value] 调试标记，只留人类可读结论；
 * 标记块降级到「更多来源数据 · 检测明细」展示
 */
const parseCheckReason = (reason?: string | null) => {
  const raw = (reason || '').trim()
  if (!raw) return { verdict: '', details: [] as string[] }
  const details = [...raw.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1])
  const verdict = raw.replace(/\[[^\]]*\]/g, '').trim()
  return { verdict: verdict || details.join('；'), details }
}

export default defineComponent({
  name: 'ShareDetailModal',
  props: {
    detail: { type: Object as PropType<ShareDetailRecord>, required: true }
  },
  setup(props) {
    // ---- 展开/复制状态：简介与更多区折叠、字段复制就近反馈（1.6s 复原）----
    const { t } = useI18n()
    const overviewExpanded = ref(false)
    const moreExpanded = ref(false)
    /** 就近反馈：刚复制完成的字段 key，短暂高亮后复原 */
    const copiedKey = ref('')
    const copiedOk = ref(true)
    let copiedTimer: ReturnType<typeof setTimeout> | null = null

    // ---- 简介溢出测量：按真实 scrollHeight 判断是否需要「展开」按钮 ----
    // 简介折叠：按真实溢出判断（字数启发式在窄行宽下会误判「展开了却没多字」）
    const overviewRef = ref<HTMLElement | null>(null)
    const overviewClamped = ref(false)
    const measureOverview = () => {
      const el = overviewRef.value
      overviewClamped.value = Boolean(el && el.scrollHeight > el.clientHeight + 1)
    }
    watch(overviewExpanded, async () => {
      await nextTick()
      measureOverview()
    })
    onMounted(() => {
      measureOverview()
      window.addEventListener('resize', measureOverview)
    })
    onUnmounted(() => window.removeEventListener('resize', measureOverview))

    // ---- 复制交互：剪贴板写入 + 就近反馈态（不弹全局 toast）----
    // 剪贴板写入：优先生命周期安全的本地实现（不弹全局 toast），execCommand 兜底非安全上下文
    const copyField = async (key: string, text: string) => {
      const ok = await writeClipboard(text)
      copiedOk.value = ok
      copiedKey.value = key
      if (copiedTimer) clearTimeout(copiedTimer)
      copiedTimer = setTimeout(() => {
        copiedKey.value = ''
        copiedTimer = null
      }, 1600)
    }

    onUnmounted(() => {
      if (copiedTimer) clearTimeout(copiedTimer)
    })

    // ---- 详情派生：TMDB 元数据 / 文件树 / 状态徽章 / 链接检测结论 ----
    const detail = props.detail || {}
    const tmdb = detail.tmdbMeta as ShareDetailRecord | undefined
    const fileTree = detail.fileTree as ShareDetailRecord | null | undefined
    const treeRoot = (fileTree?.tree || null) as FileTreeNode | null
    const sourceLabel = SOURCE_TYPE_TAG_LABEL[detail.sourceType]?.label || detail.sourceType
    // 软删行 status 保持删除前的值（库里恒无 status=2），按 deletedAt 口径显示「已删除」，与列表页徽章一致
    const statusBadge = detail.deletedAt
      ? SHARE_STATUS_BADGE[SHARE_STATUS.DELETED]
      : SHARE_STATUS_BADGE[detail.status]
    const linkBadge = LINK_STATUS_BADGE[detail.linkStatus]
    const linkTone = linkBadge?.tone || 'default'
    const checked = Boolean(detail.linkCheckedAt)
    const { verdict, details: checkDetails } = parseCheckReason(detail.linkCheckReason)

    // ---- 渲染辅助：徽章 / 字段行（带复制）/ 折叠开关 ----
    const renderBadge = (item: { label?: string; tone: string; labelKey: string }, key: string) => (
      <span key={key} class={`share-detail-badge share-detail-badge-${item.tone}`}>{t(item.labelKey)}</span>
    )

    const renderField = (label: string, value: any, options?: { copyText?: string; empty?: boolean; href?: string }) => {
      const copyKey = options?.copyText ? label : ''
      return (
        <div class="share-detail-field">
          <span class="share-detail-field-label">{label}</span>
          <span class={{ 'share-detail-field-value': true, 'share-detail-field-value-empty': options?.empty }}>
            {options?.href ? (
              <a class="share-detail-field-link" href={options.href} target="_blank" rel="noopener">
                {value}
              </a>
            ) : (
              value
            )}
            {options?.copyText && (
              <button
                class={{
                  'share-detail-copy': true,
                  'share-detail-copy-done': copiedKey.value === copyKey && copiedOk.value,
                  'share-detail-copy-fail': copiedKey.value === copyKey && !copiedOk.value
                }}
                type="button"
                onClick={() => copyField(copyKey, options.copyText!)}
              >
                {copiedKey.value === copyKey
                  ? copiedOk.value
                    ? t('common.copied')
                    : t('shareAdmin.viewer.copyFail')
                  : t('common.copy')}
              </button>
            )}
          </span>
        </div>
      )
    }

    const renderToggle = (
      expanded: boolean,
      label: string,
      onClick: () => void
    ) => (
      <Button class="share-detail-toggle" type="text" onClick={onClick}>
        <span class={{ 'share-detail-toggle-chevron': true, 'share-detail-toggle-chevron-open': expanded }} />
        {label}
      </Button>
    )

    // ---- 主渲染：顶部概览 / 评分 / 字段区 / 文件树统计 ----
    return () => {
      const rating = formatRating(tmdb?.voteAverage)
      const fileCount = Number(fileTree?.fileCount)
      const treeStats = treeRoot
        ? [
            Number.isFinite(fileCount) ? t('shareAdmin.viewer.files', { n: fileCount }) : null,
            fileTree?.totalSize != null ? formatSize(fileTree.totalSize, t) : null,
            fileTree?.probedAt ? t('shareAdmin.viewer.probedAt', { time: formatTime(fileTree.probedAt) }) : null,
            fileTree?.truncated ? t('shareAdmin.viewer.truncated') : null
          ].filter(Boolean).join(' · ')
        : ''
      return (
        <div class="admin-share-detail">
          <div class="share-detail-header">
            {tmdb?.posterPath ? (
              <img
                class="share-detail-header-poster"
                // tmdbImageUrl 返回 string | null，img src 契约为 string | undefined；null→undefined 渲染等价（Vue 两者均移除 attr）
                src={tmdbImageUrl(tmdb.posterPath, "w185") || undefined}
                alt={`${detail.title || ''} 海报`}
              />
            ) : (
              <div class="share-detail-header-poster-empty">{t('shareAdmin.viewer.noPoster')}</div>
            )}
            <div class="share-detail-header-info">
              <div class="share-detail-header-top">
                <h3 class="share-detail-header-title">{detail.title || t('shareAdmin.viewer.untitled')}</h3>
                {rating && (
                  <div class="share-detail-rating">
                    <span class="share-detail-rating-number">{rating}</span>
                    <span class="share-detail-rating-max">/ 10</span>
                    <span class="share-detail-rating-meta">
                      {tmdb?.mediaType === 'game'
                        ? t('shareAdmin.viewer.mediaGame')
                        : tmdb?.mediaType === 'tv'
                          ? t('shareAdmin.viewer.mediaTv')
                          : t('shareAdmin.viewer.mediaMovie')}
                      {tmdb?.year ? ` · ${tmdb.year}` : ''}
                    </span>
                  </div>
                )}
              </div>
              <div class="share-detail-header-tags">
                {detail.platform && <span class="share-detail-chip">{PLATFORM_LABELS[detail.platform] || detail.platform}</span>}
                {sourceLabel && <span class="share-detail-chip">{sourceLabel}</span>}
              </div>
              <div class="share-detail-header-status">
                {statusBadge && renderBadge(statusBadge, 'status')}
                {linkBadge && renderBadge(linkBadge, 'linkStatus')}
              </div>
              <div class="share-detail-header-meta">
                <span>{t('shareAdmin.viewer.views', { n: detail.viewCount ?? 0 })}</span>
                {detail.createdAt && (
                  <span>{t('shareAdmin.viewer.publishedAt', { time: formatTime(detail.createdAt) })}</span>
                )}
              </div>
              <div class="share-detail-check">
                <div class="share-detail-check-title">{t('shareAdmin.viewer.checkTitle')}</div>
                <div class={`share-detail-verdict share-detail-verdict-${linkTone}`}>
                  {checked ? (
                    <>
                      <span class="share-detail-verdict-text">
                        {verdict || t('shareAdmin.viewer.checkedNoReason')}
                      </span>
                      <span class="share-detail-verdict-time">
                        {t('shareAdmin.viewer.checkedAt', { time: formatTime(detail.linkCheckedAt) })}
                      </span>
                    </>
                  ) : (
                    <span class="share-detail-verdict-text">
                      {t('shareAdmin.viewer.notChecked')}
                    </span>
                  )}
                </div>
                {renderField(t('shareAdmin.viewer.urlField'), detail.url || '—', {
                  copyText: detail.url,
                  empty: !detail.url,
                  href: detail.url || undefined,
                })}
                {renderField(t('shareAdmin.viewer.extractCode'), detail.extractCode || '—', {
                  copyText: detail.extractCode || undefined,
                  empty: !detail.extractCode
                })}
              </div>
            </div>
          </div>

          {treeRoot && (
            <section class="share-detail-section">
              <h4 class="share-detail-section-title">
                <span class="share-detail-section-title-text">{t('shareAdmin.viewer.tree')}</span>
                <span class="share-detail-section-title-meta">{treeStats}</span>
              </h4>
              <div class="share-detail-tree"><FileTree node={treeRoot} /></div>
            </section>
          )}

          {tmdb && (
            <section class="share-detail-section">
              <h4 class="share-detail-section-title">{t('shareAdmin.viewer.mediaInfo')}</h4>
              {Array.isArray(tmdb.genres) && tmdb.genres.length > 0 && (
                <div class="share-detail-genres">
                  {tmdb.genres.map((genre: string) => (
                    <span key={genre} class="share-detail-genre">{genre}</span>
                  ))}
                </div>
              )}
              {tmdb.releaseDate && renderField(t('shareAdmin.viewer.releaseDate'), tmdb.releaseDate)}
              {tmdb.overview && (
                <>
                  <p
                    ref={overviewRef}
                    class={{
                      'share-detail-overview': true,
                      'share-detail-overview-expanded': overviewExpanded.value
                    }}
                  >
                    {tmdb.overview}
                  </p>
                  {(overviewExpanded.value || overviewClamped.value) &&
                    renderToggle(
                      overviewExpanded.value,
                      overviewExpanded.value
                        ? t('common.collapse')
                        : t('shareAdmin.viewer.expandAll'),
                      () => (overviewExpanded.value = !overviewExpanded.value)
                    )}
                </>
              )}
            </section>
          )}

          <section class="share-detail-section">
            {renderToggle(
              moreExpanded.value,
              moreExpanded.value
                ? t('shareAdmin.viewer.collapseSources')
                : t('shareAdmin.viewer.moreSources'),
              () => (moreExpanded.value = !moreExpanded.value)
            )}
            {moreExpanded.value && (
              <div class="share-detail-more">
                {checkDetails.length > 0 &&
                  renderField(t('shareAdmin.viewer.checkDetails'), checkDetails.join('；'))
                }
                {tmdb?.originalTitle && renderField(t('shareAdmin.viewer.originalTitle'), tmdb.originalTitle)}
                {tmdb?.tmdbId &&
                  renderField(
                    tmdb.source === 'custom'
                      ? t('shareAdmin.viewer.customMatchId')
                      : `${TMDB_SOURCE_LABEL[tmdb.source ?? 'tmdb'] ?? 'TMDB'} ID`,
                    tmdb.tmdbId,
                  )
                }
                {tmdb &&
                  renderField(
                    t('shareAdmin.viewer.isMatched'),
                    tmdb.notFound ? t('shareAdmin.viewer.notMatched') : t('shareAdmin.viewer.matched'),
                  )
                }
                {detail.searchQuery && renderField(t('shareAdmin.viewer.searchQuery'), detail.searchQuery)}
              </div>
            )}
          </section>
        </div>
      )
    }
  }
})
