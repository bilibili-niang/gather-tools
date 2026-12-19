import { defineComponent, computed, ref, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Tag } from '@pkg/ui'
import type { RouteMeta } from '@/router/routeMeta'
import ToolPageShell from '@/components/ToolPageShell/index'
import '@/components/ToolPageShell/toolPlain.scss'
import { copyText } from '@pkg/utils'
import { convertDateTime, nowConversion } from '../utils/dateTimeConvert'

export const routeMeta: RouteMeta = {
  title: '日期时间转换器',
  description: '日期字符串、秒/毫秒时间戳、MongoDB ObjectId、Excel 序列互转，逐行复制。',
  keywords: ['时间戳转换', '日期转换', 'unix', 'objectid', 'excel 序列'],
  requiresAuth: false,
  hideInMenu: true,
  purePage: true
}

/**
 * 日期时间转换器（W2）：任意形态输入自动识别 → 本地/ISO/数据库/GMT/时间戳/ObjectId/Excel 全格式。
 * 内核见 utils/dateTimeConvert.ts。
 */
export default defineComponent({
  name: 'ToolsDateConverter',
  setup() {
    // ---- 输入状态：日期字符串 / 错误 / 转换结果 ----
    const { t } = useI18n()
    const input = ref('')
    const error = ref('')

    // 解析副作用（写 error）放 watchEffect：computed 内写 ref 属规则禁止的反模式
    const result = ref<ReturnType<typeof convertDateTime> | null>(null)
    watchEffect(() => {
      if (!input.value.trim()) {
        result.value = null
        error.value = ''
        return
      }
      try {
        result.value = convertDateTime(input.value)
        error.value = ''
      } catch (e) {
        result.value = null
        error.value = (e as Error).message
      }
    })

    // ---- 派生：watch 输入转换 + 结果行展示 ----
    const rows = computed(() => {
      if (!result.value) return []
      const r = result.value
      return [
        { label: t('tools.ui.dateLocal'), value: `${r.local}（${r.weekday}）` },
        { label: 'ISO 8601', value: r.utcIso },
        { label: t('tools.ui.dateDatabase'), value: r.database },
        { label: 'GMT', value: r.gmt },
        { label: t('tools.ui.dateTimestampSec'), value: String(r.timestampSeconds) },
        { label: t('tools.ui.dateTimestampMs'), value: String(r.timestampMillis) },
        { label: 'MongoDB ObjectId', value: r.objectId },
        { label: t('tools.ui.dateExcelSerial'), value: String(r.excelSerial) }
      ]
    })

    return () => (
      <ToolPageShell
        title={t('tools.item.date-converter.title')}
        description={t('tools.item.date-converter.desc')}
      >
        <div class="tool-plain__panel">
          <div class="tool-plain__result-row">
            <Input
              value={input.value}
              placeholder="如 2026-09-16 09:30:00 / 1763389200 / 680a1b2c3d4e5f60718293a / 46589"
              onChange={(e: { target: { value: string } }) => (input.value = e.target.value)}
            />
            <Button
              onClick={() => {
                const now = nowConversion()
                input.value = String(now.timestampMillis)
              }}
            >
              {t('tools.ui.dateNow')}
            </Button>
          </div>
          {error.value ? (
            <>
              <div class="tool-plain__divider" />
              <div class="transform-pane__error" role="alert">{error.value}</div>
            </>
          ) : rows.value.length ? (
            <>
              <div class="tool-plain__divider" />
              {result.value ? (
                <p class="tool-plain__label">
                  {t('tools.ui.dateRecognized')} <Tag color="blue">{result.value.inputKind}</Tag>，{t('tools.ui.copyResult')}：
                </p>
              ) : null}
              <div class="unit-pane__grid">
                {rows.value.map((row) => (
                  <button
                    key={row.label}
                    class="unit-pane__row"
                    onClick={() => copyText(row.value, t('tools.ui.copiedLabel', { label: row.label }))}
                  >
                    <span class="unit-pane__row-name">{row.label}</span>
                    <span class="unit-pane__row-value">{row.value}</span>
                  </button>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </ToolPageShell>
    )
  }
})
