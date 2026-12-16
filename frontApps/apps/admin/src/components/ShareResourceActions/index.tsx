/**
 * ShareResourceActions - 分享资源管理员操作按钮组（业务通用组件）
 *
 * 面向单个分享资源的全部管理操作，封装为一个按钮组，任意展示单个资源的场景
 * （C 端详情页 / 后台列表操作列 / 详情弹窗）都可直接接入：
 *   - 仅管理员可见（非 admin 渲染 null，接口侧另有 roleMust 兜底）
 *   - 异步任务（链接检测 / TMDB 刮削）内建 WS 进度与安全超时
 *   - 数据变更后通过 onChanged 通知宿主刷新
 *
 * 内部拆分（入口契约不变）：AI 识别状态机 → ./aiReview（useAiReview）；编辑标签弹窗 → ./TagEditModal
 *
 * props:
 *   - record:    ShareItem（至少含 id/status/extractCode/tmdbMeta）
 *   - onChanged: 任一操作成功后的刷新回调
 *   - navigateToWorkAfterAiReview: AI 识别完成后跳转到资源当前归属的作品页
 *     （作品页宿主传 true——识别可能改变作品分组，跳转到正确作品页；列表/详情宿主不传）
 */
import { computed, defineComponent, ref, type PropType, type VNode } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Menu, message, Modal, Popover } from '@pkg/ui'
import { useModal, usePermissionStore } from '@pkg/core'
import { commonDelete } from '@pkg/utils'
import { SHARE_HOME_LIST_SNAPSHOT_KEY } from '@/views/share/home'
import {
  adminBatchShareStatus,
  adminLinkCheck,
  adminRefreshFileTree,
  adminRemoveShare,
  adminRestoreShare,
  adminHardDeleteShare,
  adminTmdbEnrichByIds,
  adminMetaEnrichOne,
  adminTmdbUnbind,
  type SearchableMetaSource,
  type ShareItem
} from '@/api/share'
import { SHARE_STATUS, LINK_STATUS, SHARE_MODAL_WIDTH, WS_TOPIC_PREFIX } from '@/constants/share'
import { useShareAsyncJob } from '@/composables/useShareAsyncJob'
import TmdbManualMatchModal from '@/components/TmdbManualMatchModal'
import { useAiReview } from './aiReview'
import TagEditModal from './TagEditModal'
import './index.scss'

/** 「更多操作」下拉 Menu items 最小契约（@pkg/ui Menu items 形状；divider 项仅 type） */
interface ResourceActionMenuEntry {
  key?: string
  label?: string
  danger?: boolean
  disabled?: boolean
  type?: 'divider'
}

export default defineComponent({
  name: 'ShareResourceActions',
  props: {
    record: { type: Object as PropType<ShareItem>, required: true },
    onChanged: { type: Function as PropType<() => void>, default: undefined },
    navigateToWorkAfterAiReview: { type: Boolean, default: false },
    /** 硬删除入口（物理删除不可恢复）：仅单资源详情页开启；删除成功后回调 onPurged 由宿主导航 */
    enableHardDelete: { type: Boolean, default: false },
    onPurged: { type: Function as PropType<() => void>, default: undefined },
    /** 保存到网盘入口（仅夸克资源显示；宿主打开保存弹窗） */
    onQuarkSave: { type: Function as PropType<() => void>, default: undefined },
    /** 紧凑形态（表格操作列内嵌）：隐藏「管理员操作」标签条 */
    compact: { type: Boolean, default: false },
    /** dropdown 形态（表格操作列）：操作收进「更多」下拉，展开才渲染菜单——
     *  1000 行 × 全量按钮的 vdom 压力场景用（buttons 形态每行 8-10 个按钮组件） */
    mode: { type: String as PropType<'buttons' | 'dropdown'>, default: 'buttons' }
  },
  setup(props) {
    // 异步任务回调形参里有 t=total，翻译函数取别名 tr 防止遮蔽
    const { t: tr } = useI18n()
    const permissionStore = usePermissionStore()
    // 任一写操作成功后，首页列表快照即刻失效：详情页改变作品归属/状态后，
    // 返回首页若仍水合旧快照会展示已不存在的卡（如资源迁到新作品后旧作品卡残留）。
    const emitChanged = () => {
      try {
        sessionStorage.removeItem(SHARE_HOME_LIST_SNAPSHOT_KEY)
      } catch {
        // 隐私模式/禁用存储时静默降级
      }
      props.onChanged?.()
    }

    // C 端接口只回线上资源，status 缺省视为 ONLINE
    const status = computed(() => props.record.status ?? SHARE_STATUS.ONLINE)
    const isOnline = computed(() => status.value === SHARE_STATUS.ONLINE)
    const isOffline = computed(() => status.value === SHARE_STATUS.OFFLINE)

    // ---- 链接检测：直接执行 ----
    const linkJob = useShareAsyncJob<{
      valid: number; invalid: number; error: number
    }, { total: number; valid: number; invalid: number; error: number }>({
      msgKey: 'share-resource-actions:link-check',
      emptyMessage: tr('shareAdmin.actions.linkNoPending'),
      runningLabel: tr('shareAdmin.actions.linkRunning'),
      start: () => adminLinkCheck({ ids: [props.record.id], limit: 1 }),
      topicPrefix: WS_TOPIC_PREFIX.linkCheck,
      estimateMsPerItem: 15_000,
      bufferMs: 30_000,
      formatProgress: (s, c, t) =>
        tr('shareAdmin.actions.linkProgress', { c, t, valid: s.valid, invalid: s.invalid, error: s.error }),
      formatDone: (s, t) => tr('shareAdmin.actions.linkDone', { valid: s.valid, invalid: s.invalid, error: s.error, total: t }),
      onFinished: emitChanged
    })

    // ---- 文件树刷新：直接执行（只更新 fileTree 列，不触碰链接健康字段） ----
    const fileTreeJob = useShareAsyncJob<
      { updated: number; unchanged: number; failed: number },
      { total: number; updated: number; unchanged: number; failed: number }
    >({
      msgKey: 'share-resource-actions:file-tree-refresh',
      emptyMessage: tr('shareAdmin.actions.treeNoPending'),
      runningLabel: tr('shareAdmin.actions.treeRunning'),
      start: () => adminRefreshFileTree([props.record.id]),
      topicPrefix: WS_TOPIC_PREFIX.fileTreeRefresh,
      estimateMsPerItem: 20_000,
      bufferMs: 30_000,
      formatProgress: (s, c, t) =>
        tr('shareAdmin.actions.treeProgress', { c, t, updated: s.updated, unchanged: s.unchanged, failed: s.failed }),
      formatDone: (s, t) =>
        tr('shareAdmin.actions.treeDone', { updated: s.updated, unchanged: s.unchanged, failed: s.failed, total: t }),
      onFinished: emitChanged
    })

    // ---- TMDB 刮削：确认后执行（会覆盖现有元数据） ----
    const tmdbJob = useShareAsyncJob<{
      enriched: number; notFound: number; failed: number
    }, { total: number; enriched: number; notFound: number; failed: number }>({
      msgKey: 'share-resource-actions:tmdb-enrich',
      emptyMessage: tr('shareAdmin.actions.tmdbNoPending'),
      runningLabel: tr('shareAdmin.actions.tmdbRunning'),
      start: () => adminTmdbEnrichByIds([props.record.id]),
      topicPrefix: WS_TOPIC_PREFIX.tmdbEnrich,
      estimateMsPerItem: 20_000,
      bufferMs: 60_000,
      formatProgress: (s, c, t, step) =>
        tr('shareAdmin.actions.tmdbProgress', { c, t, step: step?.stepLabel ? `：${step.stepLabel}` : '', success: s.enriched, notFound: s.notFound, failed: s.failed }),
      formatDone: (s, t) => tr('shareAdmin.actions.tmdbDone', { success: s.enriched, notFound: s.notFound, failed: s.failed, total: t }),
      onFinished: emitChanged
    })

    // ---- 上下架 / 恢复 / 删除 ----
    const doSetStatus = async (next: number) => {
      const label = tr(next === SHARE_STATUS.OFFLINE ? 'shareAdmin.actions.offline' : 'shareAdmin.actions.online')
      // 失败 toast 已由 api 层统一提示，这里只流程退出；成功补「已下架/已上架」提示
      const res = await adminBatchShareStatus({ ids: [props.record.id], status: next })
      if (res?.isSuccess()) message.success(tr('shareAdmin.actions.statusDone', { label }))
      emitChanged()
    }

    const setStatus = (next: number) => {
      // 下架对 C 端可见性影响大，需二次确认；上架为低风险动作直接执行
      if (next === SHARE_STATUS.OFFLINE) {
        confirmAction(
          tr('shareAdmin.actions.offlineTitle'),
          <div class="share-resource-actions__confirm">
            {tr('shareAdmin.actions.offlineBody')}
            <br />
            <span class="share-resource-actions__confirm-warn">
              {tr('shareAdmin.actions.offlineWarn')}
            </span>
          </div>,
          tr('shareAdmin.actions.offlineTitle'),
          () => doSetStatus(next)
        )
        return
      }
      doSetStatus(next)
    }

    const handleRestore = async () => {
      // adminRestoreShare 的 api 层已带 reqToast『已恢复』统一提示，组件侧不再重复弹
      const res = await adminRestoreShare(props.record.id)
      if (res?.isSuccess()) emitChanged()
    }

    const handleRemove = () => {
      commonDelete(
        // successMsg 置空静默：api 层 adminRemoveShare 已挂「已强制删除」成功提示，避免双重提示
        { id: props.record.id, name: props.record.title || props.record.id, successMsg: '' },
        (id: string) => adminRemoveShare(id),
        emitChanged
      )
    }

    // ---- 硬删除：物理清除不可恢复（详情页管理员显式操作）。onPurged 由宿主接管后续导航
    // （资源已不存在，宿主刷新反而会打出 404）；未传时按列表语义刷新
    const handleHardDelete = () => {
      confirmAction(
        tr('shareAdmin.actions.hardTitle'),
        <div class="share-resource-actions__confirm">
          {tr('shareAdmin.actions.hardLead', { name: props.record.title || props.record.id })}<b>{tr('shareAdmin.actions.hardBold')}</b>，{tr('shareAdmin.actions.hardBody1')}
          {tr('shareAdmin.actions.hardBody2')}<span class="share-resource-actions__confirm-warn">{tr('shareAdmin.actions.hardWarn')}</span>。
          <br />
          {tr('shareAdmin.actions.hardBody3')}
        </div>,
        tr('shareAdmin.actions.hardOk'),
        async () => {
          // adminHardDeleteShare 失败 resolve null（api 层 reqToast 已提示）：
          // 只有真正删成功才导航/刷新，失败保持当前页，避免宿主按『已删除』离开
          const res = await adminHardDeleteShare(props.record.id)
          if (!res?.isSuccess()) return
          if (props.onPurged) props.onPurged()
          else emitChanged()
        }
      )
    }

    // ---- 确认弹窗（统一走 @pkg/ui Modal.confirm，与 commonDelete/useCrud 同款） ----
    const confirmAction = (title: string, content: VNode, okText: string, onOk: () => unknown) => {
      Modal.confirm({
        title,
        content,
        okText,
        cancelText: tr('common.cancel'),
        // 与 commonDelete 同款高危防线：禁蒙层误关 + 焦点默认落在「取消」
        maskClosable: false,
        autoFocusButton: 'cancel',
        onOk: () => onOk()
      })
    }

    const confirmEnrich = () =>
      confirmAction(
        tr('shareAdmin.actions.rematchTitle'),
        <div class="share-resource-actions__confirm">
          {tr('shareAdmin.actions.rematchBody')}
          <br />
          <span class="share-resource-actions__confirm-warn">
            {tr('shareAdmin.actions.rematchWarn')}
          </span>
        </div>,
        tr('shareAdmin.actions.rematchOk'),
        tmdbJob.run
      )

    // ---- 多来源刮削：AniList / Bangumi / 豆瓣等同步刮削（标题取首条结果） ----
    const metaEnrichLoading = ref(false)
    const runMetaEnrich = async (source: Exclude<SearchableMetaSource, 'tmdb'>, label: string) => {
      metaEnrichLoading.value = true
      try {
        const res = await adminMetaEnrichOne(props.record.id, source)
        if (res?.isSuccess()) {
          message.success(tr('shareAdmin.actions.metaDone', { source: label }))
          emitChanged()
        }
      } finally {
        metaEnrichLoading.value = false
      }
    }

    /** 刮削来源清单（取值域=SearchableMetaSource；tmdb 走异步任务，其余同步取首条） */
    const META_ENRICH_SOURCES: { source: SearchableMetaSource; label: string; desc: string }[] = [
      { source: 'tmdb', label: 'TMDB', desc: tr('shareAdmin.actions.metaTmdbDesc') },
      { source: 'anilist', label: 'AniList', desc: tr('shareAdmin.actions.metaAnilistDesc') },
      { source: 'bangumi', label: 'Bangumi', desc: tr('shareAdmin.actions.metaBangumiDesc') },
      { source: 'game', label: 'RAWG', desc: tr('shareAdmin.actions.metaGameDesc') },
      { source: 'douban', label: '豆瓣', desc: tr('shareAdmin.actions.metaDoubanDesc') },
      { source: 'googlebooks', label: 'Google Books', desc: tr('shareAdmin.actions.metaGoogleBooksDesc') }
    ]

    /** 「刮削」入口：先选来源；TMDB 走原异步任务，其余同步刮削 */
    const openEnrichSource = () => {
      let modal: { close?: () => void } | null = null
      const pick = (source: SearchableMetaSource, label: string) => {
        modal?.close?.()
        if (source === 'tmdb') {
          confirmEnrich()
          return
        }
        confirmAction(
          tr('shareAdmin.actions.metaPickTitle', { source: label }),
          <div class="share-resource-actions__confirm">
            {tr('shareAdmin.actions.metaPickBody', { source: label })}
            <br />
            <span class="share-resource-actions__confirm-warn">
              {tr('shareAdmin.actions.metaPickWarn')}
            </span>
          </div>,
          tr('shareAdmin.actions.metaPickOk'),
          () => runMetaEnrich(source, label)
        )
      }
      modal = useModal({
        title: tr('shareAdmin.actions.metaSourceTitle'),
        width: 420,
        content: () => (
          <div class="share-resource-actions__enrich-sources">
            {META_ENRICH_SOURCES.map((s) => (
              <button
                key={s.source}
                type="button"
                class="share-resource-actions__enrich-source"
                disabled={metaEnrichLoading.value}
                onClick={() => pick(s.source, s.label)}
              >
                <span class="share-resource-actions__enrich-source-label">{s.label}</span>
                <span class="share-resource-actions__enrich-source-desc">{s.desc}</span>
              </button>
            ))}
          </div>
        )
      })
    }

    // ---- AI 识别：状态机原样迁至 ./aiReview（useAiReview）——WS 订阅、5 分钟安全超时、
    //      识别后跳转与 onBeforeUnmount teardown 随迁；此处 setup 顶层调用一次，
    //      dropdown 与 buttons 双形态共用同一 runner（单实例语义与迁出前一致）
    const { aiReviewing, openAiReview } = useAiReview({
      recordId: () => props.record.id,
      navigateToWorkAfterAiReview: () => props.navigateToWorkAfterAiReview,
      onChanged: emitChanged
    })

    const openManualMatch = () => {
      let modal: { close?: () => void } | null = null
      modal = useModal({
        title: tr('shareAdmin.actions.manualMatchTitle'),
        width: SHARE_MODAL_WIDTH.TMDB_MANUAL_MATCH,
        rootClassName: 'tmdb-manual-match-modal-wrapper',
        centered: true,
        content: () => (
          <TmdbManualMatchModal
            share={props.record}
            onSuccess={() => {
              // 2026-10-03 起弹窗内操作后原地刷新自身列表，不再自动关闭——宿主只刷新数据
              emitChanged()
            }}
            onClose={() => modal?.close?.()}
          />
        )
      })
    }

    // ---- 自动匹配（2026-10-03）：手动匹配错了之后一键恢复自动链路 ----
    // 后端富化管线对 manualMatch 行一律拒绝（enrichShareNow/批量任务同守卫），
    // 恢复自动 = 先解除手动绑定（清主绑定与标记）再触发 TMDB 富化异步任务；
    // 手动添加的附加作品边（evidence.manual）不受解除影响
    const openAutoMatch = () => {
      confirmAction(
        tr('shareAdmin.actions.autoTitle'),
        <div class="share-resource-actions__confirm">
          {tr('shareAdmin.actions.autoBody')}
          <br />
          <span class="share-resource-actions__confirm-warn">
            {tr('shareAdmin.actions.autoWarn')}
          </span>
        </div>,
        tr('shareAdmin.actions.rematchOk'),
        async () => {
          const res = await adminTmdbUnbind({ shareId: props.record.id })
          if (res?.isSuccess()) tmdbJob.run()
        }
      )
    }

    // ---- 编辑标签：弹窗原样迁至 ./TagEditModal（表单/爬虫锁定规则/覆盖式保存随迁；
    //      saved 事件后父级 emitChanged 刷新；open 时序=回填勾选→拉取类型→再显示，与迁出前一致）----
    const tagModalRef = ref<{ open: () => void } | null>(null)
    const openTagModal = () => tagModalRef.value?.open()

    return () => {
      if (!permissionStore.hasPermission('share:manage')) return null

      // ---- 状态化操作：链接死亡（失效/异常）时，刷树/刮削/匹配/AI 识别均为无意义操作 → 隐藏；
      //     失效行主推「硬删除」（死链清理一键化，Modal.confirm 二次确认防误点）
      const linkStatus = props.record.linkStatus ?? LINK_STATUS.UNCHECKED
      const isLinkInvalid = linkStatus === LINK_STATUS.INVALID
      const isLinkError = linkStatus === LINK_STATUS.ERROR
      const linkDead = isLinkInvalid || isLinkError
      // 保存到网盘：仅夸克资源（树节点 fid 是夸克体系主键，其他平台未接入转存）
      const canQuarkSave = props.record.platform === 'QUARK' && !!props.onQuarkSave && !linkDead

      // ---- dropdown 形态：操作收进「更多」菜单（items 复用状态变量/handler，展开才渲染）----
      if (props.mode === 'dropdown') {
        const runCheck = () => linkJob.run()
        const menuItems: ResourceActionMenuEntry[] = [
          { key: 'check', label: isLinkInvalid ? tr('shareAdmin.actions.reviveCheck') : tr('shareAdmin.toolbar.checkLinks'), disabled: linkJob.active.value },
          ...(linkDead
            ? []
            : [
                { key: 'tree', label: tr('shareAdmin.actions.updateTree'), disabled: fileTreeJob.active.value },
                { key: 'enrich', label: tr('shareAdmin.actions.scrape'), disabled: tmdbJob.active.value || metaEnrichLoading.value },
                { key: 'match', label: props.record.manualMatch ? tr('shareAdmin.actions.matchAgain') : tr('shareAdmin.actions.matchManual') },
                { key: 'ai', label: aiReviewing.value ? tr('shareAdmin.actions.aiReviewing') : tr('shareAdmin.actions.aiReview'), disabled: aiReviewing.value },
                ...(props.record.manualMatch ? [{ key: 'automatch', label: tr('shareAdmin.actions.autoMatch'), disabled: tmdbJob.active.value }] : []),
                ...(canQuarkSave ? [{ key: 'quarksave', label: tr('shareAdmin.actions.saveToDrive') }] : []),
              ]),
          { type: 'divider' },
          { key: 'tags', label: tr('shareAdmin.actions.editTags') },
          ...(isOffline.value ? [{ key: 'restore', label: tr('shareAdmin.actions.restore') }, { key: 'remove', label: tr('shareAdmin.actions.delete'), danger: true }] : []),
          ...(isLinkInvalid && props.enableHardDelete ? [{ key: 'harddel', label: tr('shareAdmin.action.hardDelete'), danger: true }] : [])
        ]
        const onMenuClick = ({ key }: { key: string }) => {
          switch (key) {
            case 'check': runCheck(); break
            case 'tree': fileTreeJob.run(); break
            case 'enrich': openEnrichSource(); break
            case 'match': openManualMatch(); break
            case 'ai': openAiReview(); break
            case 'automatch': openAutoMatch(); break
            case 'quarksave': props.onQuarkSave?.(); break
            case 'tags': openTagModal(); break
            case 'restore': handleRestore(); break
            case 'remove': handleRemove(); break
            case 'harddel': handleHardDelete(); break
          }
        }
        return (
          <div class={['share-resource-actions', 'share-resource-actions--dropdown']}>
            <Popover trigger="click" placement="bottomRight">
              {{
                default: () => <Button size="small">{tr('shareAdmin.actions.moreActions')}</Button>,
                content: () => <Menu items={menuItems} onClick={onMenuClick} class="share-resource-actions__menu" />,
              }}
            </Popover>
          </div>
        )
      }

      return (
        <div class={['share-resource-actions', { 'share-resource-actions--compact': props.compact }]}>
          {!props.compact && <span class="share-resource-actions__label">{tr('shareAdmin.actions.adminActions')}</span>}
          <div class="share-resource-actions__group">
            <Button size="small" disabled={linkJob.active.value} onClick={() => linkJob.run()}>
              {isLinkInvalid ? tr('shareAdmin.actions.reviveCheck') : tr('shareAdmin.toolbar.checkLinks')}
            </Button>
            {!linkDead && (
              <Button size="small" disabled={fileTreeJob.active.value} onClick={() => fileTreeJob.run()}>
                {tr('shareAdmin.actions.updateTree')}
              </Button>
            )}
            {isOnline.value && (
              <Button size="small" danger onClick={() => setStatus(SHARE_STATUS.OFFLINE)}>
                {tr('shareAdmin.actions.offline')}
              </Button>
            )}
            {canQuarkSave && (
              <Button size="small" onClick={props.onQuarkSave}>
                {tr('shareAdmin.actions.saveToDrive')}
              </Button>
            )}
            {isOffline.value && (
              <Button size="small" type="primary" ghost onClick={() => setStatus(SHARE_STATUS.ONLINE)}>
                {tr('shareAdmin.actions.online')}
              </Button>
            )}
            {!linkDead && (
              <Button
                size="small"
                disabled={tmdbJob.active.value || metaEnrichLoading.value}
                onClick={openEnrichSource}
              >
                {tr('shareAdmin.actions.scrape')}
              </Button>
            )}
            {!linkDead && (
              <Button size="small" onClick={openManualMatch}>
                {props.record.manualMatch ? tr('shareAdmin.actions.matchAgain') : tr('shareAdmin.actions.matchManual')}
              </Button>
            )}
            {!linkDead && (
              <Button
                size="small"
                disabled={aiReviewing.value}
                onClick={openAiReview}
              >
                {aiReviewing.value ? tr('shareAdmin.actions.aiReviewing') : tr('shareAdmin.actions.aiReview')}
              </Button>
            )}
            {props.record.manualMatch && (
              <Button
                size="small"
                disabled={tmdbJob.active.value}
                onClick={openAutoMatch}
              >
                {tr('shareAdmin.actions.autoMatch')}
              </Button>
            )}
            <Button size="small" onClick={openTagModal}>{tr('shareAdmin.actions.editTags')}</Button>
            {isOffline.value && (
              <Button size="small" onClick={handleRestore}>
                {tr('shareAdmin.actions.restore')}
              </Button>
            )}
            {isOffline.value && (
              <Button size="small" danger onClick={handleRemove}>
                {tr('shareAdmin.actions.delete')}
              </Button>
            )}
            {isLinkInvalid && props.enableHardDelete && (
              <Button size="small" danger type="primary" onClick={handleHardDelete}>
                {tr('shareAdmin.action.hardDelete')}
              </Button>
            )}
          </div>

          <TagEditModal ref={tagModalRef} record={props.record} onSaved={emitChanged} />
        </div>
      )
    }
  }
})
