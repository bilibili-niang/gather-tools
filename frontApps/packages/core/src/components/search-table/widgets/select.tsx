import { Select } from '@pkg/ui'
import { computed, defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import './styles/select.scss'
import { commonSearchTableWidgetPropsDefine } from './types'

const isEmpty = (v: any) => v === '' || v === undefined || v === null

export default defineComponent({
  name: 'fw_select',
  props: commonSearchTableWidgetPropsDefine,
  setup(props) {
    const { t } = useI18n()
    const customizable = computed(() => {
      return props.config?.customizable === true
    })

    const customValue = ref<string | null>(null)
    const onSearch = (text: string) => {
      customValue.value = text
    }

    const optionsRef = computed(() => {
      let options = props.config?.options ?? []
      options = (Array.isArray(options) ? options : []).slice(0)

      // 自定义值
      if (
        customizable.value &&
        !isEmpty(customValue.value) &&
        !options.find((item: any) => item?.label === customValue.value || item?.value === customValue.value)
      ) {
        options.unshift({ label: customValue.value, value: customValue.value })
      }

      return options
    })

    const onMousedown = (e: MouseEvent) => {
      props.config?.onMousedown?.(e)
      customValue.value = null
    }

    const isFocus = ref(false)

    return () => {
      // 剥离 config 中的事件回调，避免与下方显式声明的同名 listener
      // 被 vue-jsx 合并为数组（合并后会触发
      // [Vue warn]: Invalid prop: type check failed for prop "onXxx". Expected Function, got Array）
      const {
        onSearch: _configOnSearch,
        onChange: _configOnChange,
        onBlur: _configOnBlur,
        onFocus: _configOnFocus,
        onMousedown: _configOnMousedown,
        showSearch: _configShowSearch,
        optionFilterProp: _configOptionFilterProp,
        placeholder: _configPlaceholder,
        options: _configOptions,
        ...restConfig
      } = (props.config ?? {}) as Record<string, any>

      return (
        <div class="st-filter-field">
          <label>{props.label}</label>
          <Select
            {...restConfig}
            allowClear={true}
            showSearch={customizable.value ? true : _configShowSearch}
            onSearch={customizable.value ? onSearch : _configOnSearch}
            options={optionsRef.value}
            optionFilterProp={_configOptionFilterProp ?? 'label'}
            placeholder={
              _configPlaceholder ?? (customizable.value && isFocus.value ? t('core.selectCustom') : undefined)
            }
            value={props.value as any}
            onChange={(v: any) => props.onChange?.(v)}
            onMousedown={onMousedown}
            onFocus={() => {
              isFocus.value = true
            }}
            onBlur={() => {
              isFocus.value = false
            }}
          ></Select>
        </div>
      )
    }
  }
})
