/**
 * TmdbManualMatchModal - 手动匹配影视信息弹窗组件
 *
 * 2026-09-09 泛化多来源（TMDB / AniList / Bangumi）
 * 2026-09-12 改版：搜索全平台并行（meta-search-all），来源以 Tag 区分；
 *   新增「自定义信息」模式（meta-custom-bind，source=custom）。
 * 2026-10-03 改版：
 *   1. 新增「当前匹配」区块——弹窗打开时经管理端详情接口拉取资源当前挂载的全部
 *      作品条目边（adminDetail.shareItems），主绑定/手动添加/识别证据分型展示，
 *      主绑定可解除、其它边可单条移除，操作后原地刷新（宿主只刷新数据不关弹窗）；
 *   2. 搜索匹配改多选——按选择顺序编号，序号 1 = 主匹配（写资源主身份），
 *      其余选中项挂手动断言边（evidence.manual=true），合集资源一次绑全；
 *   3. 移除「资源标题」展示与搜索预填——资源标题常与内容无关（标题党），不作为匹配暗示。
 * 2026-10-13 改版：弹窗放大（96vw/92vh 定高，两栏 flex 吃满剩余空间）；
 *   当前匹配支持多选批量移除——非主绑定边带勾选框，头部全选（半选态）+「移除所选」，
 *   主绑定不进批量（语义仍是单独的解除绑定）。
 * 2026-10-27 拆分：当前匹配区块抽至 components/CurrentMatchPanel/（detail 仍由本组件
 *   统一加载并下发，右栏文件树共用同一份数据）；自定义信息表单抽至 components/CustomBindForm/
 *   （实例常驻 + visible 控制挂载，切模式不丢草稿）。对外契约不变。
 *   2026-11-03：原模块级 JS 直注的 LAYOUT_CRITICAL_CSS 已按样式规范迁回 index.scss。
 * 复用说明：本弹窗被 ShareResourceActions（C 端详情页等）与后台列表操作列共同复用，
 * 改动只在弹窗内部，宿主无感知。
 */

import { defineComponent, ref, computed, onMounted, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import { Badge, Button, Input, message, Segmented, Spin, Switch, Tag } from '@pkg/ui'
import { FileTree } from '@pkg/core'
import {
  adminTmdbSearchAll,
  adminTmdbManualBind,
  adminGetShareDetail,
  type MetaSearchAllResult,
  type SearchableMetaSource,
  type TmdbSearchItem,
  type ShareItem
} from '@/api/share'
import { META_SOURCE_OPTIONS } from '@/constants/share'
import MetaResultList from './components/MetaResultList'
import CurrentMatchPanel from './components/CurrentMatchPanel'
import CustomBindForm from './components/CustomBindForm'
import './index.scss'

/** 可搜索来源 Tab（2026-10-09 抽离到 constants/share META_SOURCE_OPTIONS——
 *  取值域/顺序跟随 @pkg/config META_SOURCES 真源，label 带内容类型说明） */
const SOURCE_OPTIONS = META_SOURCE_OPTIONS

type MatchMode = 'search' | 'custom'

export default defineComponent({
  name: 'TmdbManualMatchModal',
  props: {
    share: { type: Object as () => ShareItem, required: true }
  },
  emits: ['success', 'close'],
  setup(props, { emit }) {
    const { t } = useI18n()
    const mode = ref<MatchMode>('search')

    // ---- 管理端详情（当前匹配 + 右栏文件树共用同一份数据），打开时拉取 ----
    const detail = ref<ShareItem | null>(null)
    const detailLoading = ref(false)
    const detailError = ref(false)

    const loadDetail = async () => {
      detailLoading.value = true
      detailError.value = false
      try {
        const res = await adminGetShareDetail(props.share.id)
        if (res?.isSuccess()) {
          detail.value = res.getData()
        } else {
          detailError.value = true
        }
      } catch {
        detailError.value = true
      } finally {
        detailLoading.value = false
      }
    }
    onMounted(() => {
      void loadDetail()
    })

    /** 任意变更（绑定/解绑/移除边/设主）后：弹窗内原地刷新 + 通知宿主刷新
     *  （子组件边操作/自定义绑定成功后 emit changed 回流到这里） */
    const refreshAfterChange = async () => {
      await loadDetail()
      emit('success')
    }

    // ---- 资源文件树（右栏匹配依据）：复用 adminDetail 返回的 fileTree，零新增请求 ----
    const treeRef = ref<any>(null)
    const treeData = computed(() => detail.value?.fileTree?.tree ?? null)
    const treeTruncated = computed(() => detail.value?.fileTree?.truncated === true)
    // FileTree 默认全展开，侧栏场景挂载后收起，管理员按需展开
    watch(treeData, async () => {
      await nextTick()
      treeRef.value?.collapseAll?.()
    })

    // ---- 搜索模式：全平台并行搜索 + 多选 ----
    const searchQuery = ref('')
    const searching = ref(false)
    const allResult = ref<MetaSearchAllResult | null>(null)
    const activeSource = ref<SearchableMetaSource>('tmdb')
    /** 多选集合（保序）：序号 1 = 主匹配，其余挂附加作品边 */
    const selectedResults = ref<TmdbSearchItem[]>([])
    const binding = ref(false)
    // 0926 误配治理：绑定后移除选中集合之外的关联边（跨媒介误配场景；合集资源关闭）
    const purgeForeignWorks = ref(true)

    const hasResultOf = (source: SearchableMetaSource) =>
      !!allResult.value?.sources[source]?.results.length

    const handleSearch = async () => {
      if (!searchQuery.value.trim()) {
        message.warning(t('shareAdmin.matchModal.enterKeyword'))
        return
      }
      searching.value = true
      try {
        const res = await adminTmdbSearchAll({ query: searchQuery.value.trim() })
        if (res?.isSuccess()) {
          allResult.value = res.getData() ?? null
          // 自动切到第一个有结果的来源（顺序 TMDB → AniList → Bangumi）
          const firstHit = SOURCE_OPTIONS.find(opt => hasResultOf(opt.value))
          activeSource.value = firstHit?.value ?? 'tmdb'
          if (allResult.value && !firstHit) {
            message.info(t('shareAdmin.matchModal.noResultsAll'))
          }
        }
      } finally {
        // 失败提示由 api 层 reqToast 统一处理（失败 resolve null），这里只负责复位 loading
        searching.value = false
      }
    }

    // 切换查看来源：保留已选集合（可跨来源组合选中）
    const handleSourceTagClick = (source: SearchableMetaSource) => {
      activeSource.value = source
    }

    const handleToggle = (item: TmdbSearchItem) => {
      const key = `${item.source}:${item.externalId}`
      const index = selectedResults.value.findIndex(
        s => `${s.source}:${s.externalId}` === key
      )
      if (index > -1) selectedResults.value.splice(index, 1)
      else selectedResults.value.push(item)
    }

    // 确认绑定选中集合（首位=主匹配，其余=附加作品边）
    const handleBind = async () => {
      if (!selectedResults.value.length) {
        message.warning(t('shareAdmin.matchModal.selectOne'))
        return
      }
      binding.value = true
      try {
        const res = await adminTmdbManualBind({
          shareId: props.share.id,
          items: selectedResults.value.map(item => ({
            // 搜索结果 source 恒为可搜索来源（custom 仅由自定义绑定产生、不参与搜索），类型超集一次性收窄
            source: item.source as SearchableMetaSource,
            externalId: item.externalId,
            mediaType: item.mediaType
          })),
          purgeForeignWorks: purgeForeignWorks.value
        })
        if (res?.isSuccess()) {
          // 成功提示已由 api 层 reqToast（「手动绑定成功」）统一弹出，这里只清选中并刷新
          selectedResults.value = []
          await refreshAfterChange()
        }
      } finally {
        // 失败提示由 api 层 reqToast 统一处理（失败 resolve null），这里只负责复位 loading
        binding.value = false
      }
    }

    // ---- 自定义表单提交与状态在 CustomBindForm 内（底部按钮经 ref 读取/调用） ----
    const customFormRef = ref<any>(null)

    return () => (
      <div class="tmdb-manual-match-modal">
        <div class="tmdb-manual-match-modal__body">
          <div class="tmdb-manual-match-modal__main">
            {/* 当前匹配：detail 由本组件加载下发，边操作状态在子组件，变更经 changed 回流刷新 */}
            <CurrentMatchPanel
              shareId={props.share.id}
              detail={detail.value}
              detailLoading={detailLoading.value}
              detailError={detailError.value}
              onChanged={() => void refreshAfterChange()}
              onReload={() => void loadDetail()}
            />

            {/* 模式切换：搜索匹配 / 自定义信息 */}
            <div class="tmdb-manual-match-modal__mode">
              <Segmented
                value={mode.value}
                onUpdate:value={(val) => {
                  // SegmentedValue（string|number）守卫收窄回 MatchMode；options 只产 search/custom 两值，运行时恒命中
                  if (val === 'search' || val === 'custom') mode.value = val
                }}
                options={[
                  { label: t('shareAdmin.matchModal.modeSearch'), value: 'search' },
                  { label: t('shareAdmin.matchModal.modeCustom'), value: 'custom' }
                ]}
              />
            </div>

            {mode.value === 'search' && (
              <>
                {/* 搜索区域：一次搜全部平台，来源以 Tag 区分；不预填资源标题（标题常与内容无关） */}
                <div class="tmdb-manual-match-modal__search">
                  <Input
                    value={searchQuery.value}
                    onUpdate:value={(val: string) => (searchQuery.value = val)}
                    placeholder={t('shareAdmin.matchModal.searchPlaceholder')}
                    onPressEnter={handleSearch}
                  />
                  <Button type="primary" loading={searching.value} onClick={handleSearch}>
                    {t('shareAdmin.matchModal.search')}
                  </Button>
                </div>

                {/* 来源 Tag 行：有结果的来源展示红点，点击切换查看 */}
                {allResult.value && (
                  <div class="tmdb-manual-match-modal__source-tags">
                    {SOURCE_OPTIONS.map(opt => {
                      const outcome = allResult.value?.sources[opt.value]
                      const failed = outcome && !outcome.ok
                      return (
                        <Badge
                          key={opt.value}
                          dot={hasResultOf(opt.value)}
                          offset={[-4, 0]}
                          class="tmdb-manual-match-modal__source-badge"
                        >
                          <Tag
                            color={activeSource.value === opt.value ? 'primary' : undefined}
                            class="tmdb-manual-match-modal__source-tag--clickable"
                            title={failed ? outcome!.error || t('shareAdmin.matchModal.sourceFailed') : undefined}
                            onClick={() => handleSourceTagClick(opt.value)}
                          >
                            {opt.label}
                            {failed ? t('shareAdmin.matchModal.failedSuffix') : ''}
                          </Tag>
                        </Badge>
                      )
                    })}
                  </div>
                )}

                {/* 搜索结果列表（当前来源，多选：按选择顺序编号，首位=主匹配） */}
                <MetaResultList
                  results={allResult.value?.sources[activeSource.value]?.results ?? []}
                  selected={selectedResults.value}
                  loading={searching.value}
                  error={allResult.value?.sources[activeSource.value]?.error ?? null}
                  onToggle={handleToggle}
                />
              </>
            )}

            {/* 自定义信息表单（实例常驻保草稿，visible 控制挂载，等价原条件渲染） */}
            <CustomBindForm
              ref={customFormRef}
              shareId={props.share.id}
              purgeForeignWorks={purgeForeignWorks.value}
              visible={mode.value === 'custom'}
              onChanged={() => void refreshAfterChange()}
            />
          </div>

          {/* 右栏：资源文件树（匹配依据；数据复用 adminDetail 的 fileTree） */}
          <aside class="tmdb-manual-match-modal__tree">
            <div class="tmdb-manual-match-modal__tree-head">
              <span class="tmdb-manual-match-modal__tree-title">{t('shareAdmin.matchModal.fileTree')}</span>
              {treeData.value && (
                <div class="tmdb-manual-match-modal__tree-actions">
                  <Button size="small" type="text" onClick={() => treeRef.value?.expandAll?.()}>
                    {t('shareAdmin.matchModal.expand')}
                  </Button>
                  <Button size="small" type="text" onClick={() => treeRef.value?.collapseAll?.()}>
                    {t('shareAdmin.matchModal.collapse')}
                  </Button>
                </div>
              )}
            </div>
            {detailLoading.value ? (
              <div class="tmdb-manual-match-modal__tree-empty">
                <Spin />
              </div>
            ) : treeData.value ? (
              <div class="tmdb-manual-match-modal__tree-scroll">
                <FileTree ref={treeRef} node={treeData.value} />
              </div>
            ) : (
              <div class="tmdb-manual-match-modal__tree-empty">{t('shareAdmin.matchModal.treeEmpty')}</div>
            )}
            {treeTruncated.value && (
              <div class="tmdb-manual-match-modal__tree-truncated">{t('shareAdmin.matchModal.treeTruncated')}</div>
            )}
          </aside>
        </div>

        {/* 底部操作区：开关条 + 按钮整体 sticky 粘在 body 底部，内容再多也常驻可见 */}
        <div class="tmdb-manual-match-modal__action-bar">
          {/* 绑定后清理误配关联（0926）：默认开启；多选时语义=保留选中集合、移除其它 */}
          <div class="tmdb-manual-match-modal__purge">
            <div class="tmdb-manual-match-modal__purge-text">
              <span class="tmdb-manual-match-modal__purge-label">{t('shareAdmin.matchModal.purgeLabel')}</span>
              <span class="tmdb-manual-match-modal__purge-hint">
                {mode.value === 'search' && selectedResults.value.length > 1
                  ? t('shareAdmin.matchModal.purgeOn', { n: selectedResults.value.length })
                  : t('shareAdmin.matchModal.purgeOff')}
              </span>
            </div>
            <Switch
              checked={purgeForeignWorks.value}
              onChange={(v: any) => (purgeForeignWorks.value = v === true)}
            />
          </div>

          {/* 底部按钮 */}
          <div class="tmdb-manual-match-modal__footer">
            <Button onClick={() => emit('close')}>{t('shareAdmin.matchModal.close')}</Button>
            {mode.value === 'search' ? (
              <Button
                type="primary"
                disabled={!selectedResults.value.length}
                loading={binding.value}
                onClick={handleBind}
              >
                {selectedResults.value.length > 1
                  ? t('shareAdmin.matchModal.bindCount', { n: selectedResults.value.length })
                  : t('shareAdmin.matchModal.confirmBind')}
              </Button>
            ) : (
              <Button
                type="primary"
                disabled={!customFormRef.value?.customForm?.title?.trim()}
                loading={customFormRef.value?.customBinding === true}
                onClick={() => customFormRef.value?.handleCustomBind()}
              >
                {t('shareAdmin.matchModal.saveAndBind')}
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }
})
