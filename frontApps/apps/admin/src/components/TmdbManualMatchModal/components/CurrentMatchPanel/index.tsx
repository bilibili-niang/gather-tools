/**
 * CurrentMatchPanel - 当前匹配面板（TmdbManualMatchModal 子组件）
 *
 * 2026-10-27 自 TmdbManualMatchModal 原地拆出（纯移动不改逻辑）：
 * 展示资源当前挂载的全部作品条目边（主绑定 / 手动添加 / AI 识别证据分型），
 * 支持解除主绑定、设为主绑定、单条移除、非主绑定边多选批量移除。
 * detail 由父级统一加载（父级右栏文件树共用同一份数据，避免双请求），
 * 本组件只消费；边操作成功后 emit('changed')，由父级刷新 detail 并转发 success。
 * 样式沿用父级已加载 index.scss 的 __current/__edge BEM 完整类名，本组件不建 scss。
 */
import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Checkbox, Spin, message } from '@pkg/ui'
import {
  adminTmdbUnbind,
  adminSetPrimaryItem,
  adminDeleteShareItemEdge,
  type ShareItem,
  type ShareItemEdge
} from '@/api/share'
import {
  KIND_TAG_LABEL,
  ITEM_EXTERNAL_SOURCE_TAG_LABEL,
  ITEM_MATCH_STATUS_TAG_LABEL
} from '@/constants/share'
import { tmdbImageUrl } from '@pkg/utils'
import { useConfirmAction } from '@/composables/useConfirmAction'

export default defineComponent({
  name: 'CurrentMatchPanel',
  props: {
    /** 资源 ID：边操作接口入参（原 handleXxx 里的 props.share.id） */
    shareId: { type: String, required: true },
    /** 管理端详情（tmdbMeta / manualMatch / shareItems 边列表），由父级加载下发 */
    detail: { type: Object as () => ShareItem | null, default: null },
    detailLoading: { type: Boolean, default: false },
    detailError: { type: Boolean, default: false }
  },
  emits: ['changed', 'reload'],
  setup(props, { emit }) {
    const { t } = useI18n()
    const isManualMatch = computed(() => props.detail?.manualMatch === true)
    /** 当前挂载的全部作品边，主绑定条目排最前 */
    const currentEdges = computed<ShareItemEdge[]>(() => {
      const edges = props.detail?.shareItems ?? []
      return [...edges].sort((a, b) => Number(!a.isPrimary) - Number(!b.isPrimary))
    })

    const kindLabelOf = (edge: ShareItemEdge) => KIND_TAG_LABEL[edge.kind]?.label ?? edge.kind
    const seasonLabelOf = (edge: ShareItemEdge) =>
      edge.seasonNumber > 0 ? t('shareAdmin.matchModal.seasonSuffix', { n: edge.seasonNumber }) : ''
    const sourceLabelOf = (edge: ShareItemEdge) =>
      ITEM_EXTERNAL_SOURCE_TAG_LABEL[edge.externalSource]?.label ?? edge.externalSource
    /** 边分型：isPrimary=主绑定条目（tmdbMeta 指向，可能带识别证据）；manual=手动断言边；其余=AI 识别证据边 */
    const edgeTypeOf = (edge: ShareItemEdge) => {
      if (edge.isPrimary) return 'primary' as const
      if (edge.evidence?.manual === true) return 'manual' as const
      return 'evidence' as const
    }

    // ---- 解除主绑定（清除 tmdbMeta + manualMatch + 主绑定镜像边；危险操作走 useConfirmAction 二次确认） ----
    const unbinding = ref(false)
    const doUnbind = async () => {
      unbinding.value = true
      try {
        // 成功/失败提示由 api 层 reqToast 统一处理（失败 resolve null）
        const res = await adminTmdbUnbind({ shareId: props.shareId })
        if (res) emit('changed')
      } finally {
        unbinding.value = false
      }
    }
    const handleUnbind = () => {
      useConfirmAction({
        title: t('shareAdmin.matchModal.unbindTitle'),
        content: () => t('shareAdmin.matchModal.unbindBody'),
        confirmText: t('shareAdmin.matchModal.unbindOk'),
        danger: true,
        onConfirm: doUnbind
      })
    }

    // ---- 移除单条作品边（条目管理同款接口；条目因此无边时后端连带删除；危险操作走 useConfirmAction 二次确认） ----
    const removingEdgeId = ref('')
    const doRemoveEdge = async (edge: ShareItemEdge) => {
      removingEdgeId.value = edge.id
      try {
        // api 层成功静默（批量场景由汇总提示防刷屏），单条删除在此补回成功提示
        const res = await adminDeleteShareItemEdge(edge.id, props.shareId)
        if (res) {
          message.success(t('shareAdmin.matchModal.edgeRemoved'))
          selectedEdgeIds.value = selectedEdgeIds.value.filter(id => id !== edge.id)
          emit('changed')
        }
      } finally {
        removingEdgeId.value = ''
      }
    }
    const handleRemoveEdge = (edge: ShareItemEdge) => {
      useConfirmAction({
        title: t('shareAdmin.matchModal.removeEdgeTitle'),
        content: () => t('shareAdmin.matchModal.removeEdgeBody', { title: edge.title }),
        confirmText: t('shareAdmin.matchModal.removeEdgeOk'),
        danger: true,
        onConfirm: () => doRemoveEdge(edge)
      })
    }

    // ---- 当前匹配多选批量移除：勾选非主绑定边 → 一并移除（主绑定仍走单独的解除绑定） ----
    const selectedEdgeIds = ref<string[]>([])
    /** 可勾选集合 = 非主绑定边（主绑定语义是"解除绑定"清主身份，不进批量删边） */
    const selectableEdges = computed(() =>
      currentEdges.value.filter(edge => edgeTypeOf(edge) !== 'primary')
    )
    const allSelected = computed(
      () =>
        selectableEdges.value.length > 0 &&
        selectableEdges.value.every(edge => selectedEdgeIds.value.includes(edge.id))
    )
    const someSelected = computed(() =>
      selectableEdges.value.some(edge => selectedEdgeIds.value.includes(edge.id))
    )
    const toggleEdgeSelect = (edge: ShareItemEdge, checked: boolean) => {
      if (checked) selectedEdgeIds.value.push(edge.id)
      else selectedEdgeIds.value = selectedEdgeIds.value.filter(id => id !== edge.id)
    }
    const toggleSelectAll = (checked: boolean) => {
      selectedEdgeIds.value = checked ? selectableEdges.value.map(edge => edge.id) : []
    }
    const batchRemoving = ref(false)
    const doBatchRemove = async () => {
      batchRemoving.value = true
      try {
        let removed = 0
        for (const id of selectedEdgeIds.value) {
          // 成败提示已由 api 层 reqToast 逐条统一弹出（成功「已移除关联资源」/失败对应 msg）
          const res = await adminDeleteShareItemEdge(id, props.shareId)
          if (res) removed++
        }
        if (removed > 0) message.success(t('shareAdmin.matchModal.bulkRemoved', { n: removed }))
        selectedEdgeIds.value = []
        emit('changed')
      } finally {
        batchRemoving.value = false
      }
    }
    const handleBatchRemove = () => {
      const count = selectedEdgeIds.value.length
      useConfirmAction({
        title: t('shareAdmin.matchModal.bulkRemoveTitle'),
        content: () => t('shareAdmin.matchModal.bulkRemoveBody', { n: count }),
        confirmText: t('shareAdmin.matchModal.bulkRemoveOk'),
        danger: true,
        onConfirm: doBatchRemove
      })
    }

    // ---- 设为主绑定：把已挂载条目断言为资源主身份（标题跟随该作品，不动其它边） ----
    /** 契约边界：custom 条目或有外部平台 ID 且 kind 为影视四枚举的条目才可设主绑定 */
    const canSetPrimary = (edge: ShareItemEdge) => {
      if (edge.externalSource === 'custom') return true
      return (
        !!edge.externalId &&
        edge.externalSource !== 'none' &&
        ['movie', 'tv', 'game', 'book'].includes(edge.kind)
      )
    }
    const settingPrimaryId = ref('')
    const handleSetPrimary = async (edge: ShareItemEdge) => {
      settingPrimaryId.value = edge.id
      try {
        const res = await adminSetPrimaryItem({ shareId: props.shareId, itemId: edge.id })
        if (res?.isSuccess()) {
          // 成功提示已由 api 层 reqToast（「已设为主绑定」）统一弹出，这里只通知宿主刷新
          emit('changed')
        }
      } finally {
        // 失败提示由 api 层 reqToast 统一处理（失败 resolve null），这里只负责复位 loading
        settingPrimaryId.value = ''
      }
    }

    return () => (
      <div class="tmdb-manual-match-modal__current">
        <div class="tmdb-manual-match-modal__current-head">
          <span class="tmdb-manual-match-modal__current-title">{t('shareAdmin.matchModal.currentTitle')}</span>
          {!props.detailLoading && !props.detailError && (
            <span class="tmdb-manual-match-modal__current-count">
              {t('shareAdmin.matchModal.itemCount', { n: currentEdges.value.length })}
            </span>
          )}
          {selectableEdges.value.length > 0 && (
            <div class="tmdb-manual-match-modal__current-batch">
              <Checkbox
                checked={allSelected.value}
                indeterminate={!allSelected.value && someSelected.value}
                onChange={(e: { target: { checked: boolean } }) => toggleSelectAll(e.target.checked)}
              >
                {t('shareAdmin.matchModal.selectAll')}
              </Checkbox>
              {selectedEdgeIds.value.length > 0 && (
                <Button size="small" danger loading={batchRemoving.value} onClick={handleBatchRemove}>
                  {t('shareAdmin.matchModal.removeSelected', { n: selectedEdgeIds.value.length })}
                </Button>
              )}
            </div>
          )}
        </div>
        {props.detailLoading ? (
          <div class="tmdb-manual-match-modal__current-state">
            <Spin />
          </div>
        ) : props.detailError ? (
          <div class="tmdb-manual-match-modal__current-state">
            <span>{t('shareAdmin.matchModal.currentLoadFail')}</span>
            <Button size="small" onClick={() => emit('reload')}>
              {t('shareAdmin.matchModal.retry')}
            </Button>
          </div>
        ) : currentEdges.value.length === 0 ? (
          <div class="tmdb-manual-match-modal__current-state">{t('shareAdmin.matchModal.noCurrent')}</div>
        ) : (
          <div class="tmdb-manual-match-modal__edge-list">
            {currentEdges.value.map(edge => {
              const edgeType = edgeTypeOf(edge)
              const evidencePaths = edge.evidence?.paths ?? []
              const metaParts = [
                `${kindLabelOf(edge)}${seasonLabelOf(edge)}`,
                sourceLabelOf(edge),
                ...(edgeType === 'primary' ? [isManualMatch.value ? t('shareAdmin.matchModal.manualMatch') : t('shareAdmin.matchModal.autoMatch')] : []),
                ...(evidencePaths.length > 0 ? [t('shareAdmin.matchModal.evidence', { n: evidencePaths.length })] : [])
              ]
              return (
                <div
                  key={edge.id}
                  class={{
                    'tmdb-manual-match-modal__edge': true,
                    'tmdb-manual-match-modal__edge--primary': edgeType === 'primary'
                  }}
                >
                  {edgeType !== 'primary' && (
                    <Checkbox
                      class="tmdb-manual-match-modal__edge-check"
                      checked={selectedEdgeIds.value.includes(edge.id)}
                      onChange={(e: { target: { checked: boolean } }) =>
                        toggleEdgeSelect(edge, e.target.checked === true)
                      }
                    />
                  )}
                  <div class="tmdb-manual-match-modal__edge-poster">
                    {edge.posterPath ? (
                      <img src={tmdbImageUrl(edge.posterPath, 'w200') || undefined} alt={edge.title} />
                    ) : (
                      <span class="tmdb-manual-match-modal__edge-poster-empty">{t('shareAdmin.matchModal.noPoster')}</span>
                    )}
                  </div>
                  <div class="tmdb-manual-match-modal__edge-info">
                    <div class="tmdb-manual-match-modal__edge-title">
                      <span class="tmdb-manual-match-modal__edge-name">
                        {edge.title}
                        {edge.year ? ` (${edge.year})` : ''}
                      </span>
                      {edgeType === 'primary' && (
                        <span class="tmdb-manual-match-modal__badge tmdb-manual-match-modal__badge--primary">{t('shareAdmin.matchModal.primary')}</span>
                      )}
                      {edgeType === 'manual' && (
                        <span class="tmdb-manual-match-modal__badge">{t('shareAdmin.matchModal.manualAdded')}</span>
                      )}
                      {edge.matchStatus === 'notFound' && (
                        <span class="tmdb-manual-match-modal__badge tmdb-manual-match-modal__badge--invalid">
                          {ITEM_MATCH_STATUS_TAG_LABEL.notFound.label}
                        </span>
                      )}
                    </div>
                    <div class="tmdb-manual-match-modal__edge-meta">
                      <span class="tmdb-manual-match-modal__edge-meta-text">
                        {metaParts.filter(Boolean).join(' · ')}
                      </span>
                      {/* 证据路径 inline 并入 meta 行（原独占一行浪费纵向空间）；
                          完整路径仍在 title 悬停可见，点击/操作契约不变 */}
                      {evidencePaths.length > 0 && (
                        <span
                          class="tmdb-manual-match-modal__edge-paths"
                          title={evidencePaths.join('\n')}
                        >
                          {evidencePaths[0]}
                          {evidencePaths.length > 1 ? t('shareAdmin.matchModal.evidenceMore', { n: evidencePaths.length }) : ''}
                        </span>
                      )}
                    </div>
                  </div>
                  <div class="tmdb-manual-match-modal__edge-actions">
                    {edgeType === 'primary' && isManualMatch.value && (
                      <Button
                        size="small"
                        type="text"
                        danger
                        loading={unbinding.value}
                        onClick={() => void handleUnbind()}
                      >
                        {t('shareAdmin.matchModal.unbindOk')}
                      </Button>
                    )}
                    {edgeType !== 'primary' && canSetPrimary(edge) && (
                      <Button
                        size="small"
                        type="text"
                        loading={settingPrimaryId.value === edge.id}
                        title={t('shareAdmin.matchModal.setPrimaryHint')}
                        onClick={() => void handleSetPrimary(edge)}
                      >
                        {t('shareAdmin.matchModal.setPrimary')}
                      </Button>
                    )}
                    {edgeType !== 'primary' && (
                      <Button
                        size="small"
                        type="text"
                        danger
                        loading={removingEdgeId.value === edge.id}
                        onClick={() => void handleRemoveEdge(edge)}
                      >
                        {t('shareAdmin.matchModal.removeEdgeOk')}
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  }
})
