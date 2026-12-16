import { computed, defineComponent, onMounted, type PropType, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import './styles/grid.scss'
import './styles/filter.scss'

import type {
  CascaderProps,
  DatePickerProps,
  InputNumberProps,
  InputProps,
  SelectProps,
  TimePickerProps,
  TimeRangePickerProps
} from '@pkg/ui'
import { Button, Icon } from '@pkg/ui'

import Input from './widgets/input'
import InputNumber from './widgets/input-number'
import RangeNumber from './widgets/range-number'
import Select from './widgets/select'
// import RangePicker from './widgets/range-picker'
import RangePicker from './widgets/dynamic-range-picker'
import DatePicker from './widgets/date-picker'
import TimePicker from './widgets/time-picker'
import TimeRangePicker from './widgets/time-range-picker'
import SizeCondition from './widgets/size-condition'
import { QueryDic } from './utils'
import Cascader from './widgets/cascader'
import { parseDynamicDateRange } from './widgets/dynamic-range-picker/utils'

const widgets = {
  input: Input,
  'input-number': InputNumber,
  'range-number': RangeNumber,
  select: Select,
  'date-picker': DatePicker,
  'range-picker': RangePicker,
  'time-picker': TimePicker,
  'time-range-picker': TimeRangePicker,
  cascader: Cascader,
  'size-condition': SizeCondition
}

type FilterWidgetType = keyof typeof widgets

type FilterWidgetConfig = {
  input: InputProps
  'input-number': InputNumberProps
  'range-number': { [key: string]: any }
  select: SelectProps
  'date-picker': DatePickerProps
  'range-picker': DatePickerProps
  'time-picker': TimePickerProps
  'time-range-picker': TimeRangePickerProps
  cascader: CascaderProps
  'size-condition': { operator?: 'gte' | 'lte' | 'eq'; value?: number }
  'goods-selector': any
  'biz-dict': {
    code: string
  } & Exclude<SelectProps, ['options']>
}

type FlexCol =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24

export type FilterItem<T> = keyof T extends infer U
  ? U extends keyof T
    ? {
      key: string
      label: string
      type?: U
      widget?: (props: any) => any
      config?: T[U]
      autoSearchOnChange?: boolean
      flex?: FlexCol
      fixed?: boolean
      hidden?: boolean
      withWrap?: boolean
      maxWidth?: number
      minWidth?: number
      // func?: QueryDic | keyof typeof QueryDic
    }
    : never
  : never

export type FilterDefine = {
  list: FilterItem<FilterWidgetConfig>[]
  autoSearchOnChange?: boolean
  format?: (rawParams: Record<string, any>) => Record<string, any>
  default?: Record<string, any>
}

export default defineComponent({
  name: '',
  props: {
    filter: {
      type: Object as PropType<FilterDefine>
    },
    defaultState: {
      type: Object
    }
  },
  emits: {
    search: (payload: any) => true,
    reset: () => true
  },
  setup(props, { emit, expose }) {
    const { t } = useI18n()
    const expanded = ref(false)
    const filteredList = computed(() => {
      return (props.filter?.list || []).filter((item) => {
        return !item.hidden
      })
    })
    const listRef = computed(() => {
      const list = filteredList.value

      if (expanded.value) {
        return list
      }
      const l: FilterDefine['list'] = list.filter((item) => !!item.fixed)
      if (l.length === 0) {
        return list.slice(0, 1)
      }
      return l
    })

    const state = reactive<Record<string, any>>(props.defaultState ?? {})

    const getWidget = (item: FilterItem<FilterWidgetConfig>) => {
      const { key, label, type, config, widget } = item
      const targetWidget = widget ?? (type ? (widgets as any)[type] : null)

      let withWrap = item.withWrap

      if (widget) {
        withWrap = withWrap ?? true
      }

      if (!targetWidget) {
        return (
          <div class="st-filter-field">
            <label class="st-filter-field-warning">{t('core.filter.widgetMissing', { type })}</label>
          </div>
        )
      }

      const onChange = (value: any) => {
        state[key] = value
        const shouldAutoSearch = item.autoSearchOnChange ?? props.filter?.autoSearchOnChange
        if (shouldAutoSearch) {
          onSearch()
        }
      }

      const Comp = <targetWidget label={label} config={config} value={state[key]} onChange={onChange}/>
      return withWrap ? (
        <div class="st-filter-field">
          <label>{label}</label>
          {Comp}
        </div>
      ) : (
        Comp
      )
    }

    const onSearch = () => {
      emit('search', getFilterState())
      emit('reset')
    }

    const getFilterState = () => {
      const payload: Record<string, any> = {}
      Object.keys(state).forEach((key) => {
        const value = state[key]
        const filterDefine = filteredList.value.find((item) => item.key === key)
        if (filterDefine?.type === 'range-picker') {
          let _value = value
          if (typeof value === 'string') {
            _value = parseDynamicDateRange(value)
          }
          payload[`${key}_${QueryDic.DATE_GE}`] = _value[0]
          payload[`${key}_${QueryDic.DATE_LE}`] = _value[1]
        } else {
          payload[key] = value
        }
      })
      return props.filter?.format?.(payload) ?? payload
    }

    const setFilterState = (newState: Record<string, any>, autoRefresh = true) => {
      for (const key in state) {
        delete state[key]
      }
      Object.assign(state, newState)
      if (autoRefresh) {
        onSearch()
      }
    }

    // 增量合并（不清空已有 key、不触发搜索）：列头筛选写透用。
    // 值为 undefined 也会覆盖（Object.assign 语义），用于「清除该列筛选」
    const patchFilterState = (partial: Record<string, any>) => {
      Object.assign(state, partial)
    }

    // state 一并暴露：SearchTable 把列 filteredValue 从这里受控投影，
    // 顶部筛选条修改/重置时列头过滤图标能同步跟随清空
    expose({
      state,
      getFilterState,
      setFilterState,
      patchFilterState
    })

    const onReset = () => {
      for (const key in state) {
        delete state[key]
      }
      onSearch()
    }

    onMounted(() => {
      onSearch()
    })

    return () => {
      return (
        <div class={['st-filter st-grid', expanded.value && '--full']}>
          {listRef.value.map((item) => {
            return (
              <div
                class={['st-filter-item', `st-grid-col-${item.flex ?? 6}`]}
                /* exception: props 驱动动态尺寸 */
                style={{
                  minWidth: item.minWidth ? `${item.minWidth}px` : undefined,
                  maxWidth: item.maxWidth ? `${item.maxWidth}px` : undefined
                }}
              >
                {getWidget(item)}
              </div>
            )
          })}
          <div class="st-filter-search">
            <Button
              class="st-filter-btn"
              icon={<Icon name="search"/>}
              type="primary"
              onClick={onSearch}
            >
              {t('core.filter.search')}
            </Button>
            <Button class="st-filter-btn --reset" type="text" onClick={onReset}>
              {t('core.filter.reset')}
            </Button>
            {(expanded.value ? true : listRef.value.length < (filteredList.value.length ?? 0)) && (
              <Button
                class="st-filter-fold"
                type="text"
                onClick={() => (expanded.value = !expanded.value)}
                icon={<Icon class={['st-filter-fold-icon', expanded.value && '--expanded']} name="down"/>}
              >
                {t(expanded.value ? 'core.filter.collapse' : 'core.filter.more')}
              </Button>
            )}
          </div>
        </div>
      )
    }
  }
})
