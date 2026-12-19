import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { formatDate } from '@pkg/core'
import { CRON_PRESETS, getNextRun, validateCronExpression } from '@/utils/cronUtils'

export const routeMeta: RouteMeta = {
  title: '定时任务表达式生成',
  description: 'cron 表达式（5 字段）校验、常用模板与下次执行时间预览。',
  keywords: ['cron', 'crontab', '定时任务', '表达式', '下次执行'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

const FIELD_LABEL_KEYS = ['tools.ui.cronFieldMinute', 'tools.ui.cronFieldHour', 'tools.ui.cronFieldDay', 'tools.ui.cronFieldMonth', 'tools.ui.cronFieldWeek']

/** cron 表达式工具（W2）：复用 src/utils/cronUtils（与后端同规则校验） */
export default defineComponent({
  name: 'ToolsCrontabGenerator',
  setup() {
    const { t } = useI18n()
    // ---- 输入状态：cron 表达式 + 字段拆分 + 校验状态 ----
    const expr = ref('0 9 * * 1-5')

    const fields = computed(() => expr.value.trim().split(/\s+/))

    // ---- 派生计算：表达式校验状态 + 预设模板套用 ----
    const status = computed(() => {
      if (!expr.value.trim()) return { state: 'empty' as const }
      if (!validateCronExpression(expr.value)) {
        return { state: 'invalid' as const, message: t('tools.ui.cronInvalid') }
      }
      const next = getNextRun(expr.value)
      return { state: 'ok' as const, next: next ? formatDate(next) : t('tools.ui.cronNoMatch') }
    })

    const applyPreset = (value: string) => {
      expr.value = value
    }

    return () => (
      <ToolPageShell title={t('tools.item.crontab-generator.title')} description={t('tools.item.crontab-generator.desc')}>
        <div class="tool-plain__panel">
          <span class="tool-plain__label">{t('tools.ui.cronExpression')}</span>
          <div class="tool-plain__result-row">
            <Input
              value={expr.value}
              placeholder="*/5 * * * *"
              onChange={(e: { target: { value: string } }) => (expr.value = e.target.value)}
            />
            <Button type="primary" onClick={() => copyText(expr.value.trim(), t('tools.ui.copiedExpression'))}>
              {t('tools.ui.copyShort')}
            </Button>
          </div>
          {fields.value.length === 5 && status.value.state !== 'invalid' ? (
            <div class="cron-pane__fields">
              {fields.value.map((field, i) => (
                <Tag key={i}>{t(FIELD_LABEL_KEYS[i])}：{field}</Tag>
              ))}
            </div>
          ) : null}
          <div class="tool-plain__divider" />
          {status.value.state === 'invalid' ? (
            <div class="transform-pane__error" role="alert">{status.value.message}</div>
          ) : status.value.state === 'ok' ? (
            <div class="unit-pane__row-static">
              <span class="unit-pane__row-name">{t('tools.ui.cronNextRun')}</span>
              <span class="unit-pane__row-value">{status.value.next}</span>
            </div>
          ) : null}
          <div class="tool-plain__divider" />
          <span class="tool-plain__label">{t('tools.ui.cronTemplates')}</span>
          <div class="tool-plain__controls">
            {CRON_PRESETS.map((preset) => (
              <Button key={preset.expr} size="small" onClick={() => applyPreset(preset.expr)}>
                {t(preset.labelKey)}
              </Button>
            ))}
          </div>
        </div>
      </ToolPageShell>
    )
  }
})
