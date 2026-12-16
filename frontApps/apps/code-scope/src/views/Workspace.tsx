import './workspace.scss'
import { computed, defineComponent, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectStore } from '../stores/project'
import { useViewStateStore } from '../stores/viewState'
import IssuesOverview from '../components/IssuesOverview'
import IssuesTable from '../components/IssuesTable'
import DependencyGraph from '../components/DependencyGraph'
import SymbolGraph from '../components/SymbolGraph'
import FileDetailPanel from '../components/FileDetailPanel'
import ExportDialog from '../components/ExportDialog'
import SettingsDialog from '../components/SettingsDialog'
import LegendPanel from '../components/LegendPanel'

const PERF_OPTIONS = [
  { key: 'auto', name: '自动（按文件数分级）' },
  { key: '0', name: 'L0 全量（所有能力）' },
  { key: '1', name: 'L1 降级（克隆阈值提高）' },
  { key: '2', name: 'L2 最小（禁图/环/克隆）' },
] as const

/** 引擎能力名 → 用户可读（F10 §7 能力矩阵口径） */
const SKIPPED_LABELS: Record<string, string> = { cycle: '循环检测', graph: '依赖图', clone: '克隆检测' }

const GUIDE_STEPS = [
  { title: '选择项目', desc: 'CodeScope 分析任意 JS/TS 项目的未引用代码、循环依赖、重复代码与依赖健康。现在选择一个项目目录开始。', action: 'pick' as const },
  { title: '查看问题', desc: '清单视图展示六类问题，左栏可点击直跳；支持白名单与误报治理，治理后默认隐藏。', action: null },
  { title: '图视图下钻', desc: '依赖图单击节点看详情，双击下钻符号级引用图；导出按钮生成 Markdown/JSON/CSV 报告。', action: null },
  { title: '用示例项目试试', desc: '内置示例项目包含循环依赖、未引用文件与未使用依赖，一键体验完整分析流程。', action: 'sample' as const },
]

/**
 * P2 三栏工作台（E1 §2/§4）：顶部工具栏 48 + 左栏 260 + 中部 flex（依赖图/清单）+ 右栏 360（D3 详情）+ 状态栏 28。
 * 四态矩阵按 E1 §5；F10 性能模式下拉与提示条；F1 新版提示。
 */
export default defineComponent({
  name: 'Workspace',
  setup() {
    const store = useProjectStore()
    const viewState = useViewStateStore()
    const { activeView } = storeToRefs(viewState)
    const listMode = ref<'overview' | 'table'>('overview')
    const activeType = ref<string | null>(null)
    const selectedIssue = ref<IssueItemPayload | null>(null)
    const overviewRef = ref<InstanceType<typeof IssuesOverview> | null>(null)
    const drillFilePath = ref<string | null>(null)
    const focusSymbolId = ref<string | null>(null)
    const showExport = ref(false)
    const showSettings = ref(false)
    const showProjects = ref(false)
    const recentProjects = ref<ProjectRecordPayload[]>([])
    const rescanPending = ref(false)
    const showGuide = ref(false)
    const guideStep = ref(0)

    const stageLabel = computed(() => {
      const stage = store.progress?.stage
      const names: Record<string, string> = {
        parse: '解析文件',
        symbols: '提取符号',
        references: '构建引用',
        analysis: '结论分析',
        persist: '写入索引',
      }
      return stage ? names[stage] ?? stage : ''
    })

    /** 左栏问题行（类型→清单直跳；颜色语义与档位一致） */
    const leftRows = computed(() => {
      const issues = store.stats?.issues
      if (!issues) return []
      return [
        { type: 'unreferenced-file', name: '未引用文件', count: issues.unreferencedFile, tone: issues.unreferencedFile > 0 ? 'danger' : 'zero' },
        { type: 'unreferenced-export', name: '未引用导出', count: issues.unreferencedExport, tone: issues.unreferencedExport > 0 ? 'danger' : 'zero' },
        { type: 'cycle', name: '循环依赖', count: issues.cycle, tone: issues.cycle > 0 ? 'danger' : 'zero' },
        { type: 'clone-pair', name: '重复代码', count: issues.clonePair, tone: issues.clonePair > 0 ? 'warning' : 'zero' },
        { type: 'unused-dep', name: '未使用依赖', count: issues.unusedDep, tone: issues.unusedDep > 0 ? 'warning' : 'zero' },
        { type: 'missing-dep', name: '缺失依赖', count: issues.missingDep, tone: issues.missingDep > 0 ? 'warning' : 'zero' },
      ]
    })

    function openType(type: string): void {
      activeType.value = type
      listMode.value = 'table'
    }

    function selectIssue(issue: IssueItemPayload): void {
      selectedIssue.value = issue
      // B4 双向联动收尾：清单点环条目 → 自动切图视图（环边已红色高亮）
      if (issue.kind === 'cycle') {
        activeView.value = 'graph'
        drillFilePath.value = null
      }
    }

    function drillSymbol(filePath: string): void {
      drillFilePath.value = filePath
      focusSymbolId.value = null
    }

    /** 图视图单击文件节点 → 构造文件级 issue 供右栏详情展示 */
    function selectFileFromGraph(filePath: string): void {
      selectedIssue.value = {
        id: filePath,
        kind: 'file',
        level: 'suspect',
        reason: '文件级依赖图节点',
        name: filePath.split('/').pop() ?? filePath,
        filePath,
        refCount: 0,
        dynamicRefCount: 0,
        dynamicRefs: [],
      }
    }

    function selectSymbol(symbol: { id: string; filePath: string; line: number }): void {
      focusSymbolId.value = symbol.id
    }

    async function rescanAndRefresh(): Promise<void> {
      await store.startScan()
      // 扫描完成自动回总览（新结果优先呈现总览卡片）
      listMode.value = 'overview'
      activeType.value = null
      selectedIssue.value = null
      rescanPending.value = false
      // setup ctx expose 在类型层不可见（vue 已知限制），此处按契约调用
      ;(overviewRef.value as unknown as { refresh?: () => Promise<void> } | null)?.refresh?.()
    }

    // ---------- E4 设置中心 / E3 项目切换 / F2 引导 ----------
    async function openProjects(): Promise<void> {
      showProjects.value = !showProjects.value
      const res = await window.codeScope?.projects.list()
      recentProjects.value = res?.records ?? []
    }

    async function pickAndSwitch(): Promise<void> {
      showProjects.value = false
      const res = await window.codeScope?.project.selectDirectory()
      if (res?.opened && res.path) await switchProject(res.path)
    }

    async function switchProject(path: string): Promise<void> {
      showProjects.value = false
      if (path === store.projectPath) return
      // E3 三分支切换：有索引秒开（清单立即呈现，重扫手动）；无索引自动扫
      await window.codeScope?.projects.touch({ path })
      store.closeProject()
      const recent = recentProjects.value.find((p) => p.path === path)
      await store.openProject(path, { useCachedIndex: Boolean(recent?.hasIndex) })
    }

    async function pinProject(path: string, pinned: boolean): Promise<void> {
      await window.codeScope?.projects.update({ action: pinned ? 'unpin' : 'pin', path })
      const res = await window.codeScope?.projects.list()
      recentProjects.value = res?.records ?? []
    }

    async function removeProject(path: string): Promise<void> {
      await window.codeScope?.projects.update({ action: 'remove', path })
      const res = await window.codeScope?.projects.list()
      recentProjects.value = res?.records ?? []
    }

    function onRescanNeeded(): void {
      // E4：需重扫设置变更 → 工具栏小点提示（rescanPending）
      rescanPending.value = true
    }

    // ---------- F10 性能分级模式（工具栏 Dropdown + 状态栏实际档） ----------
    const perfMode = ref<'auto' | 0 | 1 | 2>('auto')
    const perfLocked = ref(false)
    const showPerfMenu = ref(false)
    const perfConfirmL2 = ref(false)
    const perfAlertDismissed = ref(false)

    const activeMode = computed<0 | 1 | 2 | null>(() => store.stats?.mode ?? null)
    const skippedLabels = computed(() => (store.stats?.skippedByMode ?? []).map((k) => SKIPPED_LABELS[k] ?? k))

    async function loadPerfMode(): Promise<void> {
      const res = await window.codeScope?.perf.get()
      if (res) {
        perfMode.value = res.mode
        perfLocked.value = res.locked
      }
    }

    async function choosePerf(key: string): Promise<void> {
      if (key === '2' && !perfConfirmL2.value) {
        perfConfirmL2.value = true // F10 §4.2：L2 二次确认
        return
      }
      perfConfirmL2.value = false
      showPerfMenu.value = false
      await window.codeScope?.perf.set({
        override: key === 'auto' ? 'auto' : (Number(key) as 0 | 1 | 2),
        locked: key !== 'auto',
      })
      perfMode.value = key === 'auto' ? 'auto' : (Number(key) as 0 | 1 | 2)
      perfLocked.value = key !== 'auto'
      perfAlertDismissed.value = false
      // F10 §5：模式变更即重扫（A3 哈希缓存按文件粒度复用）
      if (store.hasProject) await rescanAndRefresh()
    }

    function closePerfMenu(): void {
      showPerfMenu.value = false
      perfConfirmL2.value = false
    }

    // ---------- F1 启动静默检查：有新版时状态栏提示 ----------
    const updateAvailable = ref<string | null>(null)

    onMounted(() => {
      void loadPerfMode()
      void window.codeScope?.update.onAvailable((v) => {
        updateAvailable.value = v
      })
    })

    // ---------- F2 首次引导 ----------
    onMounted(async () => {
      const state = await window.codeScope?.guide.state()
      if (state && !state.guided) showGuide.value = true
    })

    async function finishGuide(): Promise<void> {
      showGuide.value = false
      await window.codeScope?.guide.set({ guided: true })
    }

    async function openSample(): Promise<void> {
      showGuide.value = false
      await window.codeScope?.guide.set({ guided: true })
      const res = await window.codeScope?.sample.prepare()
      if (res) await switchProject(res.path)
    }

    return () => (
      <div class="workspace">
        <header class="workspace__toolbar">
          <div class="ws-projects">
            <button class="ws-btn" onClick={openProjects}>
              {store.projectName || '打开项目'}
            </button>
            {rescanPending.value && <span class="ws-dot" title="有设置变更待重扫" />}
            {showProjects.value && (
              <div class="ws-projects__menu">
                <button class="ws-projects__item ws-projects__item--action" onClick={pickAndSwitch}>
                  打开其他目录…
                </button>
                {recentProjects.value.map((project) => (
                  <div key={project.path} class="ws-projects__row">
                    <button class="ws-projects__item" title={project.path} onClick={() => switchProject(project.path)}>
                      {project.name}
                      {project.pinned && <span class="ws-projects__pin">📌</span>}
                      {project.invalid && <span class="ws-projects__invalid">已失效</span>}
                    </button>
                    <button class="ws-projects__op" onClick={() => pinProject(project.path, Boolean(project.pinned))}>
                      {project.pinned ? '取消固定' : '固定'}
                    </button>
                    <button class="ws-projects__op" onClick={() => removeProject(project.path)}>
                      移除
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          {store.phase === 'scanning' ? (
            <button class="ws-btn" onClick={() => store.cancelScan()}>
              取消
            </button>
          ) : (
            <button class="ws-btn ws-btn--primary" onClick={rescanAndRefresh}>
              {store.stats ? '重新扫描' : '开始扫描'}
            </button>
          )}
          <div class={{ 'ws-seg': true, 'ws-seg--disabled': store.phase === 'scanning' }} role="tablist">
            <button
              class={{ 'ws-seg__item': true, 'ws-seg__item--active': activeView.value === 'graph' }}
              disabled={store.phase === 'scanning' || activeMode.value === 2}
              title={activeMode.value === 2 ? 'L2 最小模式下图视图不可用，请调整性能模式' : undefined}
              onClick={() => (activeView.value = 'graph')}
            >
              依赖图
            </button>
            <button
              class={{ 'ws-seg__item': true, 'ws-seg__item--active': activeView.value === 'list' }}
              disabled={store.phase === 'scanning'}
              onClick={() => (activeView.value = 'list')}
            >
              清单
            </button>
          </div>
          <div class="ws-perf">
            <button class="ws-btn" onClick={() => (showPerfMenu.value ? closePerfMenu() : (showPerfMenu.value = true))}>
              性能模式：{perfMode.value === 'auto' ? '自动' : `L${perfMode.value}`}
            </button>
            {showPerfMenu.value && (
              <div class="ws-perf__menu">
                {PERF_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    class={{
                      'ws-perf__item': true,
                      'ws-perf__item--active': perfMode.value === (opt.key === 'auto' ? 'auto' : Number(opt.key)),
                      'ws-perf__item--confirm': opt.key === '2' && perfConfirmL2.value,
                    }}
                    onClick={() => choosePerf(opt.key)}
                  >
                    <span>
                      {opt.key === '2' && perfConfirmL2.value
                        ? '确认 L2？图视图将不可用'
                        : `${perfMode.value === (opt.key === 'auto' ? 'auto' : Number(opt.key)) ? '✓ ' : ''}${opt.name}`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <span class="workspace__spacer" />
          <button class="ws-btn" disabled={!store.stats || store.phase === 'scanning'} onClick={() => (showExport.value = true)}>
            导出
          </button>
          <button class="ws-btn" onClick={() => (showSettings.value = true)}>
            设置
          </button>
        </header>

        {/* F10 §4.1 模式提示条：非 L0 且未关闭时明示当前档与影响（降级禁静默铁律） */}
        {activeMode.value !== null && activeMode.value !== 0 && !perfAlertDismissed.value && (
          <div class="ws-perf-alert">
            <span>
              本次分析已进入 L{activeMode.value}
              {perfLocked.value ? '（手动锁定）' : ''}模式{skippedLabels.value.length > 0 ? `：${skippedLabels.value.join('、')}已跳过` : ''}。
            </span>
            <button class="ws-perf-alert__action" onClick={() => (showPerfMenu.value = true)}>
              调整
            </button>
            <button class="ws-perf-alert__close" title="本次会话不再提示" onClick={() => (perfAlertDismissed.value = true)}>
              ×
            </button>
          </div>
        )}

        <div class="workspace__body">
          <aside class="workspace__left">
            <p class="ws-section-title">文件</p>
            {store.stats ? <p class="ws-metric">{store.stats.files}</p> : <p class="ws-muted">扫描后展示</p>}
            {store.stats && (
              <>
                <p class="ws-section-title workspace__left-gap">问题（点击查看）</p>
                {leftRows.value.map((row) => (
                  <button
                    key={row.type}
                    class={{ 'ws-issue-line': true, 'ws-issue-line--zero': row.count === 0 }}
                    onClick={() => row.count > 0 && openType(row.type)}
                  >
                    <span>{row.name}</span>
                    <span class={`ws-issue-line__count ws-issue-line__count--${row.tone}`}>{row.count}</span>
                  </button>
                ))}
              </>
            )}
          </aside>

          <main class="workspace__center">
            {store.phase === 'scanning' ? (
              <div class="workspace__scanning">
                <p class="ws-section-title">{stageLabel.value}…</p>
                <p class="ws-metric">
                  {store.progress?.current ?? 0} / {store.progress?.total ?? 0}
                </p>
                <p class="ws-muted">{store.progress?.file}</p>
              </div>
            ) : store.stats && activeView.value === 'graph' ? (
              drillFilePath.value ? (
                <SymbolGraph
                  filePath={drillFilePath.value}
                  symbolId={focusSymbolId.value ?? undefined}
                  onSelectSymbol={selectSymbol}
                  onBack={() => (drillFilePath.value = null)}
                />
              ) : (
                <DependencyGraph onDrillSymbol={drillSymbol} onSelectFile={selectFileFromGraph} />
              )
            ) : store.stats && activeView.value === 'list' ? (
              listMode.value === 'overview' ? (
                <IssuesOverview ref={overviewRef} onOpen={openType} />
              ) : (
                <IssuesTable
                  type={activeType.value ?? ''}
                  projectRoot={store.projectPath}
                  onSelect={selectIssue}
                  onBack={() => (listMode.value = 'overview')}
                />
              )
            ) : (
              <div class="workspace__scanning">
                <p class="ws-muted">点「开始扫描」分析当前项目</p>
              </div>
            )}
          </main>

          <aside class="workspace__right">
            <FileDetailPanel issue={selectedIssue.value} projectRoot={store.projectPath} />
          </aside>
        </div>

        <footer class="workspace__status">
          {store.stats && <LegendPanel class="workspace__legend" />}
          {store.stats && (
            <span>
              {store.stats.files} 文件 · {store.stats.symbols} 符号 · {store.stats.edges} 边 · 未引用文件{' '}
              {store.stats.issues.unreferencedFile} · 未引用导出 {store.stats.issues.unreferencedExport}
            </span>
          )}
          {activeMode.value !== null && activeMode.value !== 0 && (
            <span class="ws-perf-tag" title={skippedLabels.value.length > 0 ? `已跳过：${skippedLabels.value.join('、')}` : undefined}>
              性能模式 L{activeMode.value}
            </span>
          )}
          {perfLocked.value && <span class="ws-perf-tag">已手动锁定</span>}
          {updateAvailable.value && (
            <button class="ws-update-hint" onClick={() => (showSettings.value = true)}>
              新版本 v{updateAvailable.value} 可用
            </button>
          )}
          {activeMode.value === null && !perfLocked.value && !updateAvailable.value && <span>就绪</span>}
        </footer>

        {showExport.value && (
          <div
            class="workspace__modal-mask"
            onClick={(e) => e.target === e.currentTarget && (showExport.value = false)}
          >
            <ExportDialog
              type={
                (activeType.value ?? 'unreferenced-file') as
                  | 'unreferenced-file'
                  | 'unreferenced-export'
                  | 'cycle'
                  | 'clone-pair'
                  | 'unused-dep'
                  | 'missing-dep'
              }
              level={undefined}
              keyword={undefined}
              hasData={Boolean(store.stats) && Object.values(store.stats?.issues ?? {}).some((n) => n > 0)}
              onClose={() => (showExport.value = false)}
            />
          </div>
        )}

        {showSettings.value && (
          <div
            class="workspace__modal-mask"
            onClick={(e) => e.target === e.currentTarget && (showSettings.value = false)}
          >
            <div class="workspace__modal settings-modal">
              <SettingsDialog onClose={() => (showSettings.value = false)} onRescanNeeded={onRescanNeeded} />
            </div>
          </div>
        )}

        {showGuide.value && (
          <div class="workspace__modal-mask">
            <div class="ws-guide">
              {guideStep.value < GUIDE_STEPS.length ? (
                <>
                  <div class="ws-guide__badge">
                    {guideStep.value + 1} / {GUIDE_STEPS.length}
                  </div>
                  <h3 class="ws-guide__title">{GUIDE_STEPS[guideStep.value]?.title}</h3>
                  <p class="ws-guide__desc">{GUIDE_STEPS[guideStep.value]?.desc}</p>
                  <div class="ws-guide__actions">
                    <button class="ws-btn" onClick={finishGuide}>
                      跳过
                    </button>
                    {/* F2：步骤一/末步的主操作按钮直触发对应动作 */}
                    {GUIDE_STEPS[guideStep.value]?.action === 'pick' && (
                      <button
                        class="ws-btn ws-btn--primary"
                        onClick={() => {
                          void finishGuide()
                          void pickAndSwitch()
                        }}
                      >
                        现在选择
                      </button>
                    )}
                    {GUIDE_STEPS[guideStep.value]?.action === 'sample' && (
                      <button class="ws-btn ws-btn--primary" onClick={openSample}>
                        打开示例项目
                      </button>
                    )}
                    {GUIDE_STEPS[guideStep.value]?.action === null && (
                      <button class="ws-btn ws-btn--primary" onClick={() => (guideStep.value += 1)}>
                        下一步
                      </button>
                    )}
                  </div>
                </>
              ) : null}
              <div class="ws-guide__dots">
                {GUIDE_STEPS.map((_, i) => (
                  <span key={i} class={{ 'ws-guide__dot': true, 'ws-guide__dot--active': guideStep.value === i }} />
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  },
})
