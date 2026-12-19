import { defineComponent, computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Button, Input, Select } from '@pkg/ui'
import { UNIT_GROUPS, convertUnit, type UnitGroup } from '../../utils/unitConvert'
import { copyText } from '@pkg/utils'

/**
 * 单位换算面板（W2 长度/质量/面积/能量 4 个转换器共用，2+ 工具消费阈值达成）：
 * 源单位+数值 → 目标单位实时换算（输入即算），下方附全部单位对照，点击行复制。
 */
export default defineComponent({
  name: 'ToolsUnitConverterPane',
  props: {
    groupKey: { type: String as () => UnitGroup['key'], required: true }
  },
  setup(props) {
    // ---- 状态：单位组 / 输入值 / 源与目标单位 ----
    const { t } = useI18n()
    const group = computed<UnitGroup>(() => UNIT_GROUPS[props.groupKey])
    const valueText = ref('1')
    const fromKey = ref(group.value.units[Math.floor(group.value.units.length / 2)].key)
    const toKey = ref(group.value.units[group.value.units.length - 1].key)

    // ---- 派生：单位选项 / 数值 / 换算结果 ----
    const options = computed(() => group.value.units.map((u) => ({ label: t(u.nameKey), value: u.key })))
    const numericValue = computed(() => Number(valueText.value))

    const isValid = computed(() => valueText.value.trim() !== '' && Number.isFinite(numericValue.value))

    const result = computed(() =>
      isValid.value ? convertUnit(numericValue.value, group.value, fromKey.value, toKey.value) : NaN
    )

    /** 结果展示：按数量级自适应精度，去掉多余尾零 */
    const formatValue = (v: number): string => {
      if (!Number.isFinite(v)) return '—'
      if (v === 0) return '0'
      const abs = Math.abs(v)
      if (abs >= 1e12 || abs < 1e-9) return v.toExponential(6).replace(/\.?0+e/, 'e')
      const precision = abs >= 100 ? 4 : abs >= 1 ? 6 : 10
      return String(Number(v.toPrecision(precision)))
    }

    const fromName = computed(() => {
      const key = group.value.units.find((u) => u.key === fromKey.value)?.nameKey
      return key ? t(key) : ''
    })
    const toName = computed(() => {
      const key = group.value.units.find((u) => u.key === toKey.value)?.nameKey
      return key ? t(key) : ''
    })

    const resultText = computed(() =>
      isValid.value ? `${formatValue(result.value)} ${toName.value}` : '—'
    )

    return () => (
      <div class="tool-plain__panel">
        <div class="tool-plain__controls">
          <div class="tool-plain__field">
            <span class="tool-plain__label">{t('tools.ui.valueLabel')}</span>
            <Input
              value={valueText.value}
              placeholder={t('tools.ui.valuePlaceholder')}
              onChange={(e: { target: { value: string } }) => (valueText.value = e.target.value)}
            />
          </div>
          <div class="tool-plain__field">
            <span class="tool-plain__label">{t('tools.ui.fromUnit')}</span>
            <Select
              value={fromKey.value}
              options={options.value}
              showSearch
              class="unit-pane__select"
              onChange={(v: string) => (fromKey.value = v)}
            />
          </div>
          <div class="tool-plain__field">
            <span class="tool-plain__label">{t('tools.ui.toUnit')}</span>
            <Select
              value={toKey.value}
              options={options.value}
              showSearch
              class="unit-pane__select"
              onChange={(v: string) => (toKey.value = v)}
            />
          </div>
        </div>
        <div class="tool-plain__divider" />
        <div class="tool-plain__result">
          <span class="tool-plain__label">
            {t('tools.ui.conversionResult', {
              from: fromName.value,
              rate: formatValue(convertUnit(1, group.value, fromKey.value, toKey.value)),
              to: toName.value,
            })}
          </span>
          <div class="tool-plain__result-row">
            <span class="tool-plain__big-number">{isValid.value ? formatValue(result.value) : '—'}</span>
            <span class="unit-pane__unit">{isValid.value ? toName.value : ''}</span>
            <Button
              type="primary"
              disabled={!isValid.value}
              onClick={() => copyText(resultText.value, t('tools.ui.copiedConverted'))}
            >
              {t('tools.ui.copyResult')}
            </Button>
          </div>
        </div>
        <div class="tool-plain__divider" />
        <div class="tool-plain__result">
          <span class="tool-plain__label">
            {t('tools.ui.allUnits', { title: t(group.value.titleKey), base: t(group.value.baseLabelKey) })}
          </span>
          <div class="unit-pane__grid">
            {group.value.units.map((u) => (
              <button
                key={u.key}
                class="unit-pane__row"
                disabled={!isValid.value}
                onClick={() =>
                  copyText(
                    `${formatValue(convertUnit(numericValue.value, group.value, fromKey.value, u.key))} ${t(u.nameKey)}`,
                    t('tools.ui.copiedUnit', { name: t(u.nameKey) })
                  )
                }
              >
                <span class="unit-pane__row-name">{t(u.nameKey)}</span>
                <span class="unit-pane__row-value">
                  {isValid.value ? formatValue(convertUnit(numericValue.value, group.value, fromKey.value, u.key)) : '—'}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }
})
