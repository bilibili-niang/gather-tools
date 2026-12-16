import './styles/style.scss'

import {
  computed,
  defineComponent,
  getCurrentInstance,
  type HTMLAttributes,
  isRef,
  onActivated,
  onBeforeUnmount,
  onMounted,
  onUnmounted,
  type PropType,
  reactive,
  type Ref,
  ref,
  type SlotsType,
  type VNode,
  watch,
  withModifiers
} from 'vue'

import type {TableProps} from '@pkg/ui'
import {
  Checkbox,
  Icon,
  message,
  Pagination,
  Select,
  TableSummary,
  Tooltip
} from '@pkg/ui'
import Filter, {type FilterDefine} from './filter'
import Table, {type ITableSort} from './table'
import request, {
  type ResponsePaginationData
} from '../../api/request'
import {PREFIX_CLS} from '@pkg/config'
import emitter from '../../utils/emitter'
import {snakeCase} from 'lodash-es'
import { useI18n } from 'vue-i18n'
import { coreT } from '../../locale'
import uuid from '../../utils/uuid'
import {
  useRequestErrorMessage
} from '../../hooks/useRequestErrorMessage'
import useMapView from '../../hooks/useMapView'
import useBasicLayoutStore
  from '../../stores/basic-layout'
import {
  type ComputedValue,
  useComputedValue
} from '../../hooks/useComputedValue'
import {useRoute} from 'vue-router'
import {renderAnyNode} from '@pkg/utils'
import {getColumnWidth, columnKeyOf} from './utils'
import {useColumnSettings} from './columnSettings'

// 自定义 loading 指示器：环形旋转动画
const LoadingIndicator = () => (
  <div class="st-loading-spinner">
    <svg viewBox="0 0 50 50" class="st-loading-svg">
      <circle cx="25" cy="25" r="20" fill="none" stroke-width="3" />
    </svg>
  </div>
)

export type OmittedTableProps =
  Omit<TableProps<any>, 'columns'>
  &
  HTMLAttributes
  & {
  columns?: (Exclude<TableProps<any>['columns'], undefined>[number] & {
    hidden?: boolean
  })[]
} // 拓展
  // hidden
  // 属性，支持隐藏

export interface SearchTableConfig {
  /** 表格的key，全局唯一 */
  key?: string
  className?: string
  /**
   * 区块标题（h2）。⚠️ 仅供同页多表格场景区分区块用（如 shareHealth 的「健康度趋势/异常资源」）；
   * 页面主表格【禁止传】——左侧菜单已展示页面标题，重复渲染属冗余（ESLint no-restricted-syntax 拦截）。
   * 不传时组件也不会自动回退到菜单标题。
   */
  title?: any
  titleBehind?: any
  /** 工具栏 */
  toolbar?: any
  /** 过滤器定义 */
  filter?: ComputedValue<FilterDefine>
  /** 表格配置参数，继承自 Antd Table 组件 */
  table?: OmittedTableProps | ComputedValue<OmittedTableProps>
  /** 请求地址 */
  requestURL?: string
  /** 初始分页尺寸（默认 20；仅初始化 pagination，变更走表格分页器） */
  pageSize?: number
  /**
   * 本地数据源：提供后跳过请求层（无需 requestURL），全量数组由组件做前端分页。
   * 适用于数据只存在于前端 store 的场景（如剪贴板历史）。
   * 回调会收到当前筛选条件（filter state），可在数据源内部自行过滤。
   */
  dataSource?: (filterState?: Record<string, any>) => any[]
  // 默认降序字段，默认 create_time
  defaultDescs?: string
  /** 拦截请求 */
  onInterceptRequest?: (params: RequestParams) => RequestParams
  /** 拦截响应 */
  onInterceptResponse?: <T>(response: ResponsePaginationData<T>) => ResponsePaginationData<T>
  pageSizeOptions?: (string | number)[]
  /* 是否开启多选,如果传入了function,那么在选择时会触发该方法 */
  multiple?: (payload: any) => void
  /* 多选时：选中项 id 集合（响应式对象，结构 { value: id[] }） */
  multipleValue?: { value: (string | number)[] }
  /**
   * 动态展示列：开启后表头「共 N 条」前出现「展示列」下拉多选，勾选持久化 localStorage。
   * 存储键取 config.key（需全局唯一，形如 st-columns:<key>）；未开启或未传 key 时不渲染入口。
   * fixed 列（如操作列）不可隐藏。
   */
  columnSettings?: boolean
}

type RequestParams = {
  /** 当前页码，默认 1 */
  current: number
  /** 分页尺寸 */
  size: number
  /** 排序字段key */
  ascs?: string
  /** 排序规则 asc升序，desc降序 */
  descs?: string
  /** 过滤字段key: 过滤值 */
  [filterKey: string]: any
}

const SearchTable = defineComponent({
  name: 'SearchTable',
  props: {
    tableKey: {type: String},
    columnSettings: {type: Boolean},
    dataRef: {},
    toolbar: {},
    title: {},
    titleBehind: {},
    filter: {
      type: Object as PropType<ComputedValue<FilterDefine>>
    },
    requestURL: {
      type: String
    },
    pageSize: {
      type: Number,
      default: 20
    },
    dataSource: {
      type: Function as PropType<(filterState?: Record<string, any>) => any[]>
    },
    defaultDescs: {
      type: String
    },
    table: {
      type: Object as PropType<ComputedValue<OmittedTableProps>>,
      default: () => computed({} as any)
    },
    filterCompRef: {
      type: Object as PropType<Ref>
    },
    onInterceptRequest: {
      type: Function as PropType<(params: RequestParams) => RequestParams>
    },
    onInterceptResponse: {
      type: Function as PropType<<T>(response: ResponsePaginationData<T>) => ResponsePaginationData<T>>
    },
    pageSizeOptions: {
      type: Array as PropType<Array<string | number>>,
      default: () => []
    },
    /*
     * 如果开启,会在最后一列添加多选框
     * */
    multiple: {
      type: Function as PropType<(payload: any) => void>
    },
    // 多选选中的值,是个响应式的
    multipleValue: {
      type: Object as PropType<{ value: (string | number)[] }>,
      default: () => ({value: []})
    }
  },
  slots: Object as SlotsType<{
    default: any
    title: any
    titleBehind: any
    toolbar: any
  }>,
  setup(props, {slots}) {
    const { t } = useI18n()
    const isLoading = ref(false)
    const dataSourceRef = ref<any[]>([])

    // 如果开启了多选,则引入指定的样式文件
    if (props?.multiple) {
      import('./styles/expansionStyle.scss')
    }

    const filterRef = useComputedValue(props.filter || {list: []})
    const filterComp = props.filterCompRef ?? ref()

    // columns 单一来源：table 配置既可能是普通对象，也可能是 ComputedValue
    const tableColumns = computed<any[]>(() => {
      const table = props.table as any
      const columns = table?.columns ?? table?.value?.columns ?? []
      return (columns || []) as any[]
    })

    const pagination = reactive({
      size: props.pageSize,
      current: 1,
      total: 0
    })
    const mergedPageSizeOptions = computed(() => {
      const defaults = [10, 20, 50, 100]
      const extras = (props.pageSizeOptions || [])
        .map((item) => Number(item))
        .filter((item) => Number.isFinite(item) && item > 0)
      return Array.from(new Set([...defaults, ...extras]))
        .sort((a, b) => a - b)
        .map((item) => String(item))
    })
    const tableRef = ref()
    const successRef = ref(false)
    const errorRef = ref(false)
    const sorterRef = ref<{
      descs?: string
      ascs?: string
    }>({
      descs: props.defaultDescs ?? 'create_time',
      ascs: undefined
    })
    
    let lastParams: any = {}
    // 请求序号：并发请求时只有最后一次的响应才允许写入数据，
    // 否则「先发的慢响应」会覆盖「后发的快响应」（翻页/连续筛选时数据错乱）
    let requestSeq = 0
    /** 静默刷新标记：静默时不展示 loading、不滚动回顶 */
    const silent = ref(false)
    const fetchData = (params = lastParams) => {
      lastParams = params
      // 本地数据源：跳过请求层，前端分页（数据只存在于前端 store 的场景）
      if (props.dataSource) {
        if (!silent.value) {
          isLoading.value = true
        }
        const all = props.dataSource(filterComp.value?.getFilterState?.()) ?? []
        pagination.total = all.length
        // 越界校正：数据量变少后当前页可能已不存在（如 store 删除记录），
        // 需回退到最后一页，否则表格空白但页码停留在越界值
        const maxPage = Math.max(1, Math.ceil(all.length / pagination.size))
        if (pagination.current > maxPage) {
          pagination.current = maxPage
        }
        dataSourceRef.value = all.slice(
          (pagination.current - 1) * pagination.size,
          pagination.current * pagination.size
        )
        successRef.value = true
        errorRef.value = false
        isLoading.value = false
        try {
          const dataRef: any = props.dataRef
          dataRef.value = dataSourceRef.value
        } catch {
          // ignore
        }
        // 与远程分支保持一致：数据更新后表格滚动回顶部
        try {
          if (tableRef.value?.$el && !silent.value) {
            const tableBody = tableRef.value.$el.querySelector(`.${PREFIX_CLS}-table-body`)
            if (tableBody) {
              tableBody.scrollTop = 0
            }
          }
        } catch {
          // ignore
        }
        return Promise.resolve()
      }
      if (!props.requestURL) {
        message.warning(t('core.table.requestURLWarning'))
        // 无数据源：正常结束（不 reject，避免调用方 unhandled rejection）
        return Promise.resolve()
      }
      if (!silent.value) {
        isLoading.value = true
      }
      try {
        const seq = ++requestSeq
        const onResolveHandler = (res: any) => {
          // 过期响应直接丢弃（不写数据、不改 loading 状态）
          if (seq !== requestSeq) return
          try {
            if (props.onInterceptResponse) {
              res.data = props.onInterceptResponse(res.data)
            }
          } catch {
            // ignore
          }

          successRef.value = true
          errorRef.value = false
          if (res.message) {
            message.success(res.message)
          }
          isLoading.value = false
          
          if (Array.isArray(res.data)) {
            dataSourceRef.value = res.data
          } else {
            try {
              dataSourceRef.value = res.data.records
              pagination.total = res.data.total
              pagination.size = res.data.size
              pagination.current = res.data.current
            } catch (err) {
              dataSourceRef.value = []
              pagination.total = 0
            }
          }
          try {
            const dataRef: any = props.dataRef
            dataRef.value = dataSourceRef.value
          } catch (err) {
            err
          }
          
          // 数据更新后表格自动滚动到顶部
          try {
            if (tableRef.value?.$el && !silent.value) {
              const tableBody = tableRef.value.$el.querySelector(`.${PREFIX_CLS}-table-body`)
              if (tableBody) {
                tableBody.scrollTop = 0
              }
            }
          } catch {
            // ignore
          }
        }
        const onErrorHandler = (err: any) => {
          if (seq !== requestSeq) return
          errorRef.value = true
          successRef.value = false
          dataSourceRef.value = []
          useRequestErrorMessage(err)
          isLoading.value = false
        }
        
        let requestParams = {
          current: pagination.current,
          size: pagination.size,
          // ascs: undefined,
          // descs: undefined,
          ...sorterRef.value,
          ...params
        }
        
        if (props.onInterceptRequest) {
          try {
            requestParams = props.onInterceptRequest(requestParams)
          } catch {
            // ignore
          }
        }

        return request<{ message: string }, {
            message: string
          }>({
            url: props.requestURL,
            method: 'get',
            params: requestParams
          })
            .then(onResolveHandler)
            .catch(onErrorHandler)
      } catch (err) {
        isLoading.value = false
      }
    }
    
    const onSearch = (payload: Record<string, any>) => {
      pagination.current = 1
      fetchData({...payload})
    }
    
    emitter.off(`SearchTableRefresh:${props.tableKey}`)
    emitter.off(`SearchTableSilentRefresh:${props.tableKey}`)
    emitter.on(`SearchTableRefresh:${props.tableKey}`, () => {
      fetchData()
    })

    emitter.on(`SearchTableSilentRefresh:${props.tableKey}`, async () => {
      silent.value = true
      await fetchData()
      silent.value = false
    })

    onBeforeUnmount(() => {
      emitter.off(`SearchTableRefresh:${props.tableKey}`)
      emitter.off(`SearchTableSilentRefresh:${props.tableKey}`)
    })
    
    const onPaginationChange = (page: number, size: number) => {
      pagination.current = page
      pagination.size = size
      fetchData(filterComp.value.getFilterState())
    }
    
    // 改为由 Filter 触发，有需要再调整
    // onMounted(fetchData)
    
    // 列头过滤态 → 顶部筛选条 state 的写透格式：
    // null（antd 表示已清除）→ undefined（覆盖清除）；单值数组 → 标量（筛选条 Select 可回显）
    const columnFiltersPatch = (filters?: Record<string, any[] | null>) => {
      const patch: Record<string, any> = {}
      Object.entries(filters ?? {}).forEach(([key, value]) => {
        if (value === null) {
          patch[key] = undefined
        } else if (Array.isArray(value)) {
          patch[key] = value.length === 1 ? value[0] : value
        } else {
          patch[key] = value
        }
      })
      return patch
    }

    const handleSort = (sorter: ITableSort) => {
      // 直接构造新对象：ref 包对象改内部字段不触发响应，写法易误导
      sorterRef.value = sorter.order
        ? {
          descs: sorter.order === 'desc' ? snakeCase(sorter.key) : undefined,
          ascs: sorter.order === 'asc' ? snakeCase(sorter.key) : undefined
        }
        : { descs: undefined, ascs: undefined }
      // 列头筛选写透进顶部筛选条（单一数据源；未在筛选条声明的 key 也会被
      // getFilterState 原样带出），顶部修改/重置后列头图标经受控 filteredValue 同步
      filterComp.value?.patchFilterState?.(columnFiltersPatch(sorter.filters))
      // 排序/过滤后结果集变化，回第一页避免停在原页码看到空列表
      pagination.current = 1
      fetchData(filterComp.value?.getFilterState())
    }

    const isRouteComponent = () => {
      const instance = getCurrentInstance()
      // 检查组件实例是否有 $route 和 $router 属性
      return (
        instance &&
        instance.appContext.config.globalProperties.$route !== undefined &&
        instance.appContext.config.globalProperties.$router !== undefined
      )
    }

    // 仅作为页面组件时才使用菜单栏对应标题
    // useRoute 依赖路由上下文：非路由场景（如独立布局/弹窗）会告警，故仅在确认是路由组件后调用
    const flatenSideMenus = useBasicLayoutStore().flatenSideMenus
    const routePath = isRouteComponent() ? useRoute()?.path : undefined
    const a = routePath && flatenSideMenus
      ? flatenSideMenus.find((item) => item.path === routePath)
      : undefined

    // ===== 动态展示列：逻辑抽离 columnSettings.ts（纯逻辑搬移，行为不变） =====
    const {
      columnSettingsEnabled,
      hiddenColumnKeys,
      columnSettingsOptions,
      visibleColumnKeys,
      setVisibleKeys
    } = useColumnSettings({
      enabled: () => !!(props as any).columnSettings && !!props.tableKey,
      tableKey: () => props.tableKey,
      tableColumns
    })

    // 计算表单列
    const computedColumns = computed(() => {
      // 列头过滤受控源：Filter 内部 state（expose 出来的 reactive 对象）。
      // 顶部筛选条修改/重置时这里重算，列头过滤图标同步清空
      const filterState: Record<string, any> | undefined = filterComp.value?.state
      let tempColumn = tableColumns.value.map((column) => {
        const merged: Record<string, any> = {
          ...column,
          customRender: column.customRender
            ? (...args: any[]) => {
              try {
                return column.customRender(...args)
              } catch (err) {
                // ignore
                return null
              }
            }
            : undefined
        }
        // 声明了 filters 的列走受控 filteredValue（值从筛选条 state 投影），
        // undefined/null/'' 统一映射 antd 的 null（无过滤态）
        if ((column as any).filters?.length) {
          const filterKey = (column as any).key ?? column.dataIndex
          const value = filterState?.[filterKey]
          merged.filteredValue =
            value === undefined || value === null || value === ''
              ? null
              : Array.isArray(value)
                ? value
                : [value]
        }
        return merged
      })

      // 动态展示列：过滤被隐藏的列
      if (columnSettingsEnabled.value && hiddenColumnKeys.value.length) {
        const hidden = new Set(hiddenColumnKeys.value)
        tempColumn = tempColumn.filter(col => !hidden.has(columnKeyOf(col)))
      }

      // 表单多选功能：首列注入勾选框
      if (props?.multiple) {
        tempColumn = [
          {
            dataIndex: 'selection',
            title: '',
            width: 48,
            align: 'center',
            customRender: (value: {
              record: { id: string };
              index: number;
              renderIndex: number;
              column: object
            }) => {
              return (
                <Checkbox
                  checked={props.multipleValue.value.includes(value.record.id)}
                  onChange={() => {
                    props!.multiple?.(value)
                  }}
                  class="st-multiple-checkbox"
                />
              )
            }
          },
          ...tempColumn
        ]
      }

      // 表单列宽度自适应 如果不想使用 getColumnWidth ,那直接返回 tempColumn 即可
      return getColumnWidth(tempColumn, dataSourceRef.value)
    })

    // 当前页是否全部选中：本页所有记录 id 都在选中集合内
    // （不能用「本页行数 == 选中总数」：跨页选择时会错位显示全选态）
    const isAllChecked = computed(() => {
      if (!props.multiple || !dataSourceRef.value.length) {
        return false
      }
      const selected: any[] = props.multipleValue.value ?? []
      return dataSourceRef.value.every((record: any) => selected.includes(record.id))
    })

    /*
     * 表单开启多选时footer强制使用多选状态下的footer（全选/已选计数）
     * */
    const footerComputed = computed(() => {
      if (props.multiple) {
        return (
          <div class="st-batch-bar">
            <div class="st-check-all">
              <Checkbox
                class="st-multiple-checkbox"
                onChange={() => {
                  // 提交本页所有数据
                  props!.multiple?.(dataSourceRef.value)
                }}
                checked={isAllChecked.value}
              />
              &ensp; {t('core.table.selectedItems', { count: props.multipleValue.value.length, total: dataSourceRef.value?.length })}
            </div>
          </div>
        )
      } else {
        return null
      }
    })

    const headerRef = ref<HTMLElement>()
    const tableStickyTop = ref(0)
    const onHeaderResize: ResizeObserverCallback = (e) => {
      const entry = e?.[0]
      if (!entry) return
      const target = entry.target as Element | null
      if (!target || !target.isConnected) return
      const marginBottom = Number.parseInt(getComputedStyle(target).marginBottom, 10) || 0
      tableStickyTop.value = entry.contentRect.height + marginBottom
    }
    const o = new ResizeObserver(onHeaderResize)

    /* 宽度上限已改为纯 CSS（st-body 的 max-width 跟随 --sidebar-width），
     * 不再用 JS 快照 tableMaxWidth：旧实现只在 mount / window resize 时重算，
     * 侧栏收起仅改 CSS 变量不触发 resize，快照锁死导致右侧留白（2026-12-10 修复）。 */
    onMounted(() => {
      // 无筛选字段时不渲染 Filter，首查改由组件自触发
      //（有字段时首查由 Filter onMounted emit('search') 承担，见 filter.tsx）
      if (!filterRef.value?.list?.length) {
        fetchData()
      }
    })
    
    watch(
      () => headerRef.value,
      () => {
        o.disconnect()
        if (headerRef.value) {
          o.observe(headerRef.value)
        }
      }
    )
    
    onUnmounted(() => {
      o.disconnect()
    })
    
    return () => {
      // 标题来源优先级：slots.title > props.title（支持函数形式）> 无
      const titleNode = slots.title
        ? slots.title(a?.meta?.title)
        : typeof props.title === 'function'
          ? (props.title as Function)(a?.meta?.title)
          : props.title
      return (
        <div class="st-container">
          <div
            class="st-body"
            /* exception: 动态 CSS 变量驱动 sticky 偏移，无法用 class 表达；
             * 宽度上限已移至 style.scss 的 .st-body，由 --sidebar-width 跟随布局 */
            style={{ '--table-sticky-top': `${tableStickyTop.value}px` }}
          >
            <div class="st-header"
                 ref={headerRef}>
              <div class="st-toolbar">
                <h2 key="title">
                  {titleNode && (a?.meta?.title || titleNode)}&emsp;
                  {renderAnyNode(props.titleBehind) ?? slots.titleBehind?.()}
                </h2>

                <div
                  class="st-toolbar-actions">{slots.toolbar?.() ?? renderAnyNode(props.toolbar)}</div>
              </div>
              {/* 声明了筛选字段（list 非空）才渲染筛选条：空 filter 只会产出孤零零的搜索/重置按钮 */}
              {!!(filterRef.value?.list?.length) && (
                <Filter
                  ref={filterComp}
                  filter={filterRef.value}
                  onSearch={onSearch}
                  defaultState={filterRef.value?.default ?? {}}
                />
              )}
              <div class="st-footer">
                <div class="st-footer-left">
                  {columnSettingsEnabled.value && (
                    <Select
                      class="st-column-settings-select"
                      mode="multiple"
                      allowClear
                      maxTagCount={0}
                      maxTagPlaceholder={(omitted: any[]) => t('core.table.selectedColumns', { n: omitted.length })}
                      placeholder={t('core.table.columnSettings')}
                      size="small"
                      options={columnSettingsOptions.value}
                      modelValue={visibleColumnKeys.value}
                      onUpdate:modelValue={setVisibleKeys}
                    />
                  )}
                  {isLoading.value ? (
                    <strong
                      class="st-summary">{t('core.table.loading')}</strong>
                  ) : successRef.value ? (
                    <strong class="st-summary">
                      <span>{t('core.table.total', { n: pagination.total || dataSourceRef.value.length })}</span>
                      {dataSourceRef.value.length > 1 ? (
                        <span>
                          {t('core.table.range', {
                            from: (pagination.current - 1) * pagination.size + 1,
                            to: (pagination.current - 1) * pagination.size + dataSourceRef.value.length,
                          })}
                        </span>
                      ) : (
                        pagination.total > 0 && t('core.table.rangeSingle', { from: (pagination.current - 1) * pagination.size + 1 })
                      )}
                    </strong>
                  ) : errorRef.value ? (
                    <div class="st-error">
                      <Icon
                        name="error-bold"></Icon>
                      <strong>{t('core.table.loadFailed')}</strong>
                    </div>
                  ) : (
                    ''
                  )}
                </div>

                <Pagination
                  showLessItems
                  pageSize={pagination.size}
                  current={pagination.current}
                  total={pagination.total}
                  pageSizeOptions={mergedPageSizeOptions.value}
                  showQuickJumper
                  showSizeChanger
                  onChange={onPaginationChange}
                />
              </div>
            </div>
            <div class="st-table-area">
              <div class="st-table-inner">
                <Table
                  ref={tableRef}
                  tableStickyTop={tableStickyTop.value}
                  defaultDescs={props.defaultDescs}
                  nativeProps={{
                    // table 可能是原始对象或 ComputedValue，两种形态都要兼容；
                    // 注意不可直接 spread ref（会带出 _value/dep 等内部字段）
                    ...(isRef(props.table) ? props.table.value : props.table),
                    columns: computedColumns.value,
                    dataSource: dataSourceRef.value,
                    loading: {
                      spinning: isLoading.value,
                      indicator: <LoadingIndicator />
                    }
                  }}
                  onSort={handleSort}
                >
                  {{
                    ...slots,
                    title: null,
                    summary: () => {
                      return <TableSummary
                        fixed="bottom"></TableSummary>
                    }
                  }}
                </Table>
              </div>
            </div>
            {footerComputed.value}
          </div>
        </div>
      )
    }
  }
})

export default SearchTable

export const useSearchTableRefresh = (key: string, silent?: boolean) => {
  silent ? emitter.emit(`SearchTableSilentRefresh:${key}`, {}) : emitter.emit(`SearchTableRefresh:${key}`, {})
}

/** 表格页 */
export const useSearchTable = (config: SearchTableConfig, slots?: Record<string, any>) => {
  const tableKey = config?.key ?? uuid()
  /** 刷新数据 */
  const refresh = () => useSearchTableRefresh(tableKey)
  /** 静默刷新数据，没有loading */
  const silentRefresh = () => useSearchTableRefresh(tableKey, true)
  const dataRef = ref<any[]>([])
  const filterCompRef = ref()

  const computedTable = useComputedValue(config.table!)
  
  let scrollTop = 0
  const tableRef = ref()
  const onScroll = (e: Event) => {
    scrollTop = (e.target as HTMLElement).scrollTop
  }

  // 表体内滚容器（antd scroll.y 模式生成 .ice-table-body）。
  // 该节点由 Table 内部在 sticky 判定后动态挂载，故用 MutationObserver 追踪，
  // 否则首帧查不到会导致滚动位置恢复永远失效。
  let scrollContainer: HTMLElement | null = null
  let scrollObserver: MutationObserver | null = null

  const bindScrollContainer = () => {
    const el = tableRef.value?.querySelector(
      `.${PREFIX_CLS}-table-body`
    ) as HTMLDivElement | null
    if (el === scrollContainer) return
    scrollContainer?.removeEventListener('scroll', onScroll)
    scrollContainer = el
    el?.addEventListener('scroll', onScroll)
  }

  watch(
    () => tableRef.value,
    (el) => {
      scrollObserver?.disconnect()
      scrollObserver = null
      if (!el) return
      bindScrollContainer()
      // 追踪 Table 内部动态挂载/替换滚动容器
      // 已绑定的容器仍连接在 DOM 中则无需重新查找（避免每次数据更新都做 querySelector）
      scrollObserver = new MutationObserver(() => {
        if (scrollContainer && scrollContainer.isConnected) return
        bindScrollContainer()
      })
      scrollObserver.observe(el, { childList: true, subtree: true })
    }
  )

  onBeforeUnmount(() => {
    scrollObserver?.disconnect()
    scrollObserver = null
    scrollContainer?.removeEventListener('scroll', onScroll)
    scrollContainer = null
  })

  onActivated(() => {
    try {
      // keep-alive 激活时静默刷新（有数据才刷，避免首挂重复请求）
      if (dataRef.value?.length > 0) {
        silentRefresh()
      }
    } catch (err) {
      // 静默失败：避免页面激活/切换时刷屏控制台
    }

    if (scrollContainer && scrollTop > 0) {
      scrollContainer.scrollTo({
        top: scrollTop,
        behavior: 'instant'
      })
    }
  })
  
  // className 只应作用于外层 st-wrapper：若随 config 扩散进 SearchTable，
  // 会以 DOM property 形式落到根 div 上并覆盖其 st-container 类，
  // 导致该层失去 display:flex/flex:1/min-height:100%，表格限高链断在这环
  const { className: _className } = config

  // config → 组件 props 显式映射（不用 spread）：
  // 新增 config 字段时必须显式决定是否透传，避免「组件没这个 prop 却静默接收」的双份定义漂移
  const _Table = () => {
    return (
      <div class={['st-wrapper', _className]}
           key={tableKey} ref={tableRef}>
        <SearchTable
          tableKey={tableKey}
          dataRef={dataRef}
          title={config.title}
          titleBehind={config.titleBehind}
          toolbar={config.toolbar}
          filter={config.filter}
          requestURL={config.requestURL}
          dataSource={config.dataSource}
          pageSize={config.pageSize}
          defaultDescs={config.defaultDescs}
          onInterceptRequest={config.onInterceptRequest}
          onInterceptResponse={config.onInterceptResponse}
          pageSizeOptions={config.pageSizeOptions}
          multiple={config.multiple}
          multipleValue={config.multipleValue}
          columnSettings={config.columnSettings}
        table={computedTable}
        filterCompRef={filterCompRef}
      >
        {{...slots}}
      </SearchTable>
      </div>
    )
  }

  return {
    refresh,
    Table: _Table,
    dataRef
  }
}

/** 分面表格页 */
const Comp = defineComponent({
  name: 'TabSearchTable',
  props: {
    list: {
      type: Array as PropType<any[]>,
      default: () => []
    },
    // 传递给组件的
    params: {
      type: Object,
      default: () => ({})
    }
  },
  setup(props, {expose}) {
    const { t } = useI18n()
    const current = ref(0)
    
    const toggle = (index: number) => {
      current.value = index
      cachedPage[index] = true
    }
    
    expose({
      current,
      toggle
    })
    
    const cachedPage = reactive<Record<number, boolean>>({
      0: true
    })
    
    const title = (index: number) => {
      return (
        <div class="st-tabs" key={index}>
          {props.list.map((item, index) => {
            return (
              <div
                class={['st-tab-item clickable', index === current.value && '--active']}
                onClick={() => toggle(index)}
              >
                <span>
                  {item.title ??
                    item.type?.title ??
                    item.children?.[0]?.props?.title ??
                    item.props?.title ??
                    t('core.table.tabLabel', { n: index + 1 })}
                </span>
              </div>
            )
          })}
        </div>
      )
    }
    return () => {
      return (
        <div class={['st-wrapper', '--tab']}>
          {title(current.value)}
          {props.list.map((item, index) => {
            if (!item.config) {
              return (
                cachedPage[index] && (
                  <item
                    {...item.params}
                    {...item.props}
                    hiddenTitle
                    hidden={index !== current.value}
                    /* exception: 动态 display 控制 keep-alive 显示，无法用 class 表达 */
                    style={{ display: index === current.value ? '' : 'none' }}
                  />
                )
              )
            }
            const show = index === current.value
            const cfg = item.config
            return (
              cachedPage[index] && (
                <SearchTable
                  tableKey={cfg.key || cfg.title}
                  key={index}
                  title={null}
                  titleBehind={cfg.titleBehind}
                  toolbar={cfg.toolbar}
                  filter={cfg.filter}
                  requestURL={cfg.requestURL}
                  dataSource={cfg.dataSource}
                  pageSize={cfg.pageSize}
                  defaultDescs={cfg.defaultDescs}
                  onInterceptRequest={cfg.onInterceptRequest}
                  onInterceptResponse={cfg.onInterceptResponse}
                  pageSizeOptions={cfg.pageSizeOptions}
                  multiple={cfg.multiple}
                  multipleValue={cfg.multipleValue}
                  columnSettings={cfg.columnSettings}
                  table={cfg.table}
                  /* exception: 动态 display 控制 keep-alive 显示，无法用 class 表达 */
                  style={{ display: show ? '' : 'none' }}
                ></SearchTable>
              )
            )
          })}
        </div>
      )
    }
  }
})
export const useTabSearchTable = (
  // 2026-11-16 审查修复：原三同质数组联合不支持混排（VNode 自定义页 + config 表格页同列，
  // 黄金页四标签即此形态），放宽为元素级联合——纯类型放宽，运行时与既有调用完全兼容
  list: (VNode | ReturnType<typeof useSearchTable>['Table'] | {
    title: string;
    config: SearchTableConfig
  })[]
) => {
  return <Comp list={list.filter((i) => !!i)}/>
}

type TableAction = {
  title: string
  description?: any
  /** 样式类型：danger 为危险操作（红色），default 为普通样式 */
  type?: 'danger' | 'default'
  disabled?: boolean
  hidden?: boolean
  show?: boolean
  icon?: any
  onClick?: () => void
}
const withToolTip = (item: any, desc: any) => {
  if (desc) return <Tooltip
    title={desc}>{item}</Tooltip>
  return item
}
export const useTableAction = (cfg: {
  align?: 'center' | 'left' | 'right'
  list: (TableAction | false | null | undefined)[]
}) => {
  const list = (cfg.list.filter((item) => !!item) as TableAction[]).map((item) => {
    if (item.hidden) {
      return null
    }

    const node = (
      <a
        class={[item.type === 'danger' && '--danger', item.disabled && '--disabled']}
        onClick={() => {
          if (!item.disabled) {
            if (item.onClick) {
              item.onClick()
            } else {
              message.info(coreT('core.table.deadAction', { title: item.title }))
            }
          }
        }}
      >
        {item.icon && typeof item.icon === 'string'
          ? <Icon name={item.icon}/>
          : item.icon}
        {item.title}
      </a>
    )

    return withToolTip(node, item.description)
  })
  const align = cfg.align ?? 'center'
  return (
    <div class={['st-row-actions', `st-row-actions--align-${align}`]}
         onClick={withModifiers(() => {
         }, ['stop'])}>
      {list}
    </div>
  )
}

export const useTableAddress = (address: {
  address: string
  name?: string
  longitude: number | string
  latitude: number | string
}) => {
  if (!address || !address.longitude || !address.latitude) return null
  return (
    <div
      class="color-primary--hover clickable"
      onClick={() => {
        useMapView({
          name: address.name || '',
          address: address.address,
          longitude: address.longitude,
          latitude: address.latitude
        })
      }}
    >
      <iconpark-icon
        class="st-table-address-icon"
        name="local-two"></iconpark-icon>
      {address.address}
    </div>
  )
}
