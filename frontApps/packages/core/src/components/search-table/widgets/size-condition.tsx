import {defineComponent} from 'vue'
import {useI18n} from 'vue-i18n'
import {InputNumber, Select} from '@pkg/ui'
import {
  commonSearchTableWidgetPropsDefine
} from './types'

type SizeConditionValue = {
  operator?: 'gte' | 'lte' | 'eq'
  value?: number
}

export default defineComponent({
  name: 'SearchTableSizeConditionWidget',
  props: commonSearchTableWidgetPropsDefine,
  setup(props) {
    const { t } = useI18n()
    return () => {
      const current = (props.value || {}) as SizeConditionValue
      const operator = current.operator || 'gte'
      const value = Number(current.value || 0) || undefined
      
      return (
        <div
          class="st-size-condition st-filter-field">
          <label>{t('core.sizeCondition.label')}</label>
          <Select
            class="st-size-condition__op-select"
            value={operator}
            options={[
              {label: t('core.sizeCondition.gte'), value: 'gte'},
              {label: t('core.sizeCondition.lte'), value: 'lte'},
              {label: t('core.sizeCondition.eq'), value: 'eq'}
            ]}
            suffixIcon={null}
            onUpdate:value={(next: 'gte' | 'lte' | 'eq') => {
              props.onChange?.({
                operator: next,
                value: current.value
              })
            }}
          />
          <InputNumber
            class="st-size-condition__val-input"
            value={value}
            min={0}
            precision={2}
            controls={false}
            placeholder={t('core.sizeCondition.sizePlaceholder')}
            onUpdate:value={(next: number | null) => {
              props.onChange?.({
                operator,
                value: next ?? undefined
              })
            }}
          />
        </div>
      )
    }
  }
})
