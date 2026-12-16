import './export-dialog.scss'
import { computed, defineComponent, ref, watch, type PropType } from 'vue'

type ExportType =
  | 'unreferenced-file'
  | 'unreferenced-export'
  | 'cycle'
  | 'clone-pair'
  | 'unused-dep'
  | 'missing-dep'

/**
 * P5 导出对话框（D5 §4）：格式/范围/类型三组选项 + 执行。
 * 即时保存模式；成功提示路径；空数据禁用导出。
 */
export default defineComponent({
  name: 'ExportDialog',
  props: {
    type: { type: String as PropType<ExportType>, required: true },
    level: { type: String as PropType<'confirmed' | 'suspect'>, default: undefined },
    keyword: { type: String, default: undefined },
    hasData: { type: Boolean, required: true },
    onClose: { type: Function, required: true },
    onSaved: { type: Function, default: undefined },
  },
  setup(props) {
    const format = ref<'markdown' | 'json' | 'csv'>('markdown')
    const scope = ref<'current' | 'all'>('current')
    const exporting = ref(false)
    const error = ref('')
    const savedPath = ref('')

    const canExport = computed(() => !exporting.value && (props.hasData || scope.value === 'all'))

    watch(scope, () => {
      error.value = ''
    })

    async function runExport(): Promise<void> {
      const bridge = window.codeScope
      if (!bridge) return
      exporting.value = true
      error.value = ''
      try {
        const res = (await bridge.exportReport.run({
          format: format.value,
          scope: scope.value,
          type: props.type,
          level: props.level,
          keyword: props.keyword,
        })) as { saved?: boolean; filePath?: string }
        if (res.saved && res.filePath) {
          savedPath.value = res.filePath
          props.onSaved?.(res.filePath)
        }
      } catch (e) {
        error.value = String(e).replace(/^Error: /, '')
      } finally {
        exporting.value = false
      }
    }

    return () => (
      <div class="p5">
        <header class="p5__header">
          <p class="p5__title">导出报告</p>
          <button class="p5__close" onClick={() => props.onClose?.()}>
            ×
          </button>
        </header>

        <div class="p5__body">
          <div class="p5__row">
            <span class="p5__label">导出范围</span>
            <div class="p5__radios">
              <label>
                <input type="radio" value="current" checked={scope.value === 'current'} onChange={() => (scope.value = 'current')} />
                当前视图（按筛选条件）
              </label>
              <label>
                <input type="radio" value="all" checked={scope.value === 'all'} onChange={() => (scope.value = 'all')} />
                全部问题
              </label>
            </div>
          </div>

          <div class="p5__row">
            <span class="p5__label">文件格式</span>
            <div class="p5__radios">
              <label>
                <input type="radio" value="markdown" checked={format.value === 'markdown'} onChange={() => (format.value = 'markdown')} />
                Markdown
              </label>
              <label>
                <input type="radio" value="json" checked={format.value === 'json'} onChange={() => (format.value = 'json')} />
                JSON
              </label>
              <label>
                <input type="radio" value="csv" checked={format.value === 'csv'} onChange={() => (format.value = 'csv')} />
                CSV
              </label>
            </div>
          </div>

          {error.value && <p class="p5__error">{error.value}</p>}
          {savedPath.value && <p class="p5__ok">已导出：{savedPath.value}</p>}
        </div>

        <footer class="p5__footer">
          <button class="ws-btn" onClick={() => props.onClose?.()}>
            取消
          </button>
          <button
            class="ws-btn ws-btn--primary"
            disabled={!canExport.value}
            title={props.hasData ? '' : '当前视图无数据'}
            onClick={runExport}
          >
            {exporting.value ? '导出中…' : '导出'}
          </button>
        </footer>
      </div>
    )
  },
})
