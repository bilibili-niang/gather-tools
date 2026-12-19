import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { diffLines, diffStats } from '../utils/textDiff'

export const routeMeta: RouteMeta = {
  title: '文本比较',
  description: '双栏粘贴文本，逐行对比差异（新增/删除行高亮）。',
  keywords: ['diff', '文本比较', '差异', '对比'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 文本比较（W2）：LCS 行级 diff，内核见 utils/textDiff.ts */
export default defineComponent({
  name: 'ToolsTextDiff',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：左右两侧待比对文本 ----
    const left = ref('')
    const right = ref('')

    // ---- 派生计算：文本逐行差异比对结果 ----
    const result = computed(() => {
      if (!left.value && !right.value) return null
      try {
        const rows = diffLines(left.value, right.value)
        return { ok: true as const, rows, stats: diffStats(rows) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.text-diff.title')} description={t('tools.item.text-diff.desc')}>
        <div class="tool-plain__panel">
          <div class="transform-pane">
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.diffLeft')}</span>
              <Input type="textarea"
                value={left.value}
                autoSize={{ minRows: 8, maxRows: 16 }}
                onChange={(e: { target: { value: string } }) => (left.value = e.target.value)}
              />
            </div>
            <div class="transform-pane__col">
              <span class="tool-plain__label">{t('tools.ui.diffRight')}</span>
              <Input type="textarea"
                value={right.value}
                autoSize={{ minRows: 8, maxRows: 16 }}
                onChange={(e: { target: { value: string } }) => (right.value = e.target.value)}
              />
            </div>
          </div>
          <div class="tool-plain__divider" />
          {!result.value ? null : !result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <>
              <div class="tool-plain__controls">
                <Tag color="green">{t('tools.ui.diffAdded', { count: result.value.stats.added })}</Tag>
                <Tag color="red">{t('tools.ui.diffRemoved', { count: result.value.stats.removed })}</Tag>
                <Tag>{t('tools.ui.diffUnchanged', { count: result.value.stats.unchanged })}</Tag>
              </div>
              <div class="tool-plain__divider" />
              <div>
                {result.value.rows.map((row, idx) => (
                  <div key={idx} class={`diff-pane__row diff-pane__row--${row.kind === 'same' ? 'same' : row.kind}`}>
                    <span class="diff-pane__lineno">{row.kind === 'added' ? '' : row.leftNo}</span>
                    <span class="diff-pane__lineno">{row.kind === 'removed' ? '' : row.rightNo}</span>
                    <span class="diff-pane__content">
                      {row.kind === 'added' ? '+ ' : row.kind === 'removed' ? '- ' : '  '}
                      {row.text}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </ToolPageShell>
    )
  }
})
