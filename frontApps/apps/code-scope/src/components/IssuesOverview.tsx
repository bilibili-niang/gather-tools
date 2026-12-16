import './issues-overview.scss'
import { defineComponent, onMounted, ref } from 'vue'

const CATEGORY_META: Record<string, { name: string; desc: string }> = {
  'unreferenced-file': { name: '未引用文件', desc: '入口可达性分析判定不可达的文件' },
  'unreferenced-export': { name: '未引用导出', desc: '导出后全项目零引用的符号' },
  'cycle': { name: '循环依赖', desc: '互相引用形成的环，建议按破环点解环' },
  'clone-pair': { name: '重复代码', desc: '跨文件高度相似的代码块对' },
  'unused-dep': { name: '未使用依赖', desc: 'package.json 声明但全项目零引用' },
  'missing-dep': { name: '缺失依赖', desc: '代码引用但 package.json 未声明' },
}

/**
 * D1 问题总览卡片（类型注册表驱动，双色计数；点击进 D2 明细）。
 */
export default defineComponent({
  name: 'IssuesOverview',
  props: {
    onOpen: { type: Function, required: true },
  },
  setup(props, { expose }) {
    const summary = ref<IssuesSummaryPayload | null>(null)

    async function refresh(): Promise<void> {
      summary.value = (await window.codeScope?.issues.summary()) ?? null
    }

    onMounted(() => void refresh())
    // 父级扫描完成后刷新（Workspace overviewRef.refresh()）
    expose({ refresh })

    const sum = (pick: (c: IssuesSummaryPayload['categories'][number]) => number): number =>
      (summary.value?.categories ?? []).reduce((n, c) => n + pick(c), 0)

    return () => (
      <div class="d1">
        {summary.value && (
          <p class="d1__summary">
            共发现 <strong>{sum((c) => c.total)}</strong> 个问题：确定 {sum((c) => c.confirmed)} · 疑似
            {sum((c) => c.suspect)}（基于索引 v{summary.value.indexVersion}）
          </p>
        )}

        <div class="d1__grid">
          {(summary.value?.categories ?? []).map((cat) => (
            <button
              key={cat.type}
              class={{ 'd1__card': true, 'd1__card--empty': cat.total === 0 }}
              onClick={() => props.onOpen?.(cat.type)}
            >
              <span class="d1__name">{CATEGORY_META[cat.type]?.name ?? cat.type}</span>
              <span class="d1__count">
                <em class="d1__confirmed">{cat.confirmed}</em>
                {cat.suspect > 0 && (
                  <>
                    {' + '}
                    <em class="d1__suspect">{cat.suspect}</em>
                  </>
                )}
              </span>
              <span class="d1__desc">{CATEGORY_META[cat.type]?.desc}</span>
            </button>
          ))}
        </div>
      </div>
    )
  },
})
