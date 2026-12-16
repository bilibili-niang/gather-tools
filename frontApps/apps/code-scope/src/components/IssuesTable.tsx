import './issues-table.scss'
import { defineComponent, onMounted, ref, watch } from 'vue'

const TITLE: Record<string, string> = {
  'unreferenced-file': '未引用文件',
  'unreferenced-export': '未引用导出',
  'cycle': '循环依赖',
  'clone-pair': '重复代码',
  'unused-dep': '未使用依赖',
  'missing-dep': '缺失依赖',
}

/**
 * D2 明细清单：筛选（档位/关键词）+ 分页 + D4 治理操作（白名单/误报）。
 * 行点击 → 右栏详情（父级联动）。
 */
export default defineComponent({
  name: 'IssuesTable',
  props: {
    type: { type: String, required: true },
    projectRoot: { type: String, required: true },
    onSelect: { type: Function, required: true },
    onBack: { type: Function, required: true },
  },
  setup(props) {
    const records = ref<IssueItemPayload[]>([])
    const total = ref(0)
    const page = ref(1)
    const size = ref(50)
    const level = ref<'all' | 'confirmed' | 'suspect'>('all')
    const keyword = ref('')

    /** D4 治理状态（issueMarks 按项目持久化） */
    const governance = ref<Record<string, GovernanceRecordPayload>>({})
    /** 全部视图：包含白名单/误报（默认隐藏） */
    const showGoverned = ref(false)

    async function loadGovernance(): Promise<void> {
      if (!props.projectRoot || !window.codeScope) return
      const res = await window.codeScope.governance.query({ projectPath: props.projectRoot })
      governance.value = res.records ?? {}
    }

    const markOf = (id: string): string => governance.value[id]?.status ?? 'unprocessed'

    async function setMark(id: string, status: 'whitelisted' | 'false-positive' | 'confirmed-issue' | 'unprocessed'): Promise<void> {
      const bridge = window.codeScope
      if (!bridge) return
      // 撤销标记 = 写回 unprocessed 状态（保留其余标记，不做全清）
      const records: Record<string, { status: string; updatedAt: number }> = {
        [id]: { status, updatedAt: Date.now() },
      }
      await bridge.governance.set({ projectPath: props.projectRoot, records })
      governance.value = { ...governance.value, [id]: { status, updatedAt: Date.now() } }
      // 白名单/误报后主进程默认隐藏该条目 → 重查刷新
      void query()
    }

    async function query(): Promise<void> {
      const bridge = window.codeScope
      if (!bridge) return
      const res = await bridge.issues.query({
        type: props.type,
        level: level.value === 'all' ? undefined : level.value,
        keyword: keyword.value || undefined,
        page: page.value,
        size: size.value,
        includeGoverned: showGoverned.value,
      })
      records.value = res.records
      total.value = res.total
    }

    let kwTimer: ReturnType<typeof setTimeout> | null = null
    watch(keyword, () => {
      if (kwTimer) clearTimeout(kwTimer)
      kwTimer = setTimeout(() => {
        page.value = 1
        void query()
      }, 300)
    })
    watch(level, () => {
      page.value = 1
      void query()
    })
    watch(showGoverned, () => {
      page.value = 1
      void query()
    })
    watch(page, () => void query())
    onMounted(() => {
      void query()
      void loadGovernance()
    })

    const totalPages = (): number => Math.max(1, Math.ceil(total.value / size.value))

    return () => (
      <div class="d2">
        <div class="d2__head">
          <button class="d2__back" onClick={() => props.onBack?.()}>
            ← 总览
          </button>
          <h4 class="d2__title">
            {TITLE[props.type] ?? props.type} · {total.value}
          </h4>
        </div>

        <div class="d2__filters">
          <div class="d2__seg">
            <button class={{ active: level.value === 'all' }} onClick={() => (level.value = 'all')}>
              全部
            </button>
            <button class={{ active: level.value === 'confirmed' }} onClick={() => (level.value = 'confirmed')}>
              确定
            </button>
            <button class={{ active: level.value === 'suspect' }} onClick={() => (level.value = 'suspect')}>
              疑似
            </button>
          </div>
          <input
            class="d2__kw"
            placeholder="搜索名称 / 路径"
            value={keyword.value}
            onInput={(e) => (keyword.value = (e.target as HTMLInputElement).value)}
          />
          <label class="d2__governed-toggle" title="白名单/误报条目默认隐藏">
            <input type="checkbox" checked={showGoverned.value} onChange={(e) => (showGoverned.value = (e.target as HTMLInputElement).checked)} />
            显示已治理
          </label>
        </div>

        <table class="d2__table">
          <thead>
            <tr>
              <th>对象</th>
              <th class="d2__col-level">档位</th>
              <th>理由</th>
              <th class="d2__col-mark">治理</th>
            </tr>
          </thead>
          <tbody>
            {records.value.map((rec) => (
              <tr key={rec.id} onClick={() => props.onSelect?.(rec)}>
                <td class="d2__name">
                  {rec.name}
                  <span class="d2__path">{rec.filePath}</span>
                </td>
                <td>
                  <span class={`d2__tag d2__tag--${rec.level}`}>{rec.level === 'confirmed' ? '确定' : '疑似'}</span>
                </td>
                <td class="d2__reason">{rec.reason}</td>
                <td
                  onClick={(e) => e.stopPropagation()}
                >
                  <div class="d2__marks">
                    <button
                      class={{ 'd2__mark': true, 'd2__mark--active': markOf(rec.id) === 'whitelisted' }}
                      title="加入白名单（默认隐藏，全部视图可见）"
                      onClick={() => setMark(rec.id, markOf(rec.id) === 'whitelisted' ? 'unprocessed' : 'whitelisted')}
                    >
                      白名单
                    </button>
                    <button
                      class={{ 'd2__mark': true, 'd2__mark--active': markOf(rec.id) === 'false-positive' }}
                      title="标记误报"
                      onClick={() => setMark(rec.id, markOf(rec.id) === 'false-positive' ? 'unprocessed' : 'false-positive')}
                    >
                      误报
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {records.value.length === 0 && <p class="d2__empty">没有符合条件的条目——调整筛选或重新扫描</p>}

        <div class="d2__pager">
          <button disabled={page.value <= 1} onClick={() => (page.value -= 1)}>
            上一页
          </button>
          <span>
            {page.value} / {totalPages()}
          </span>
          <button disabled={page.value >= totalPages()} onClick={() => (page.value += 1)}>
            下一页
          </button>
        </div>
      </div>
    )
  },
})
