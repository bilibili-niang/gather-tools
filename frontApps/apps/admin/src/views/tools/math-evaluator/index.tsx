import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Input } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { evaluateExpression } from '../utils/mathEval'

export const routeMeta: RouteMeta = {
  title: '数学计算器',
  description: '数学表达式实时求值：四则、幂、开方、三角（角度制）、对数、pi/e。',
  keywords: ['数学', '表达式', '计算器', '求值', '三角函数'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/** 数学计算器（W2）：输入即算，内核见 utils/mathEval.ts */
export default defineComponent({
  name: 'ToolsMathEvaluator',
  setup() {
    const { t } = useI18n()
    const expr = ref('1 + 2 * 3 ^ 2')

    const result = computed(() => {
      if (!expr.value.trim()) return { ok: true as const, text: '' }
      try {
        const value = evaluateExpression(expr.value)
        return { ok: true as const, text: String(Number(value.toPrecision(12))) }
      } catch (e) {
        return { ok: false as const, message: (e as Error).message }
      }
    })

    return () => (
      <ToolPageShell title={t('tools.item.math-evaluator.title')} description={t('tools.item.math-evaluator.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.expression')}</span>
          <Input
            value={expr.value}
            placeholder={t('tools.ui.expressionPlaceholder')}
            onChange={(e: { target: { value: string } }) => (expr.value = e.target.value)}
          />
          <div class="tool-plain__divider" />
          {!result.value.ok ? (
            <div class="transform-pane__error" role="alert">{result.value.message}</div>
          ) : (
            <span class="tool-plain__big-number">{result.value.text || '—'}</span>
          )}
          <div class="tool-plain__divider" />
          <p class="tool-plain__label">{t('tools.ui.mathSupported')}</p>
        </div>
      </ToolPageShell>
    )
  }
})
