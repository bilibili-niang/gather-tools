import { PREFIX_CLS } from '@pkg/config'
import { Table } from '@pkg/ui'
import { type PropType, computed, defineComponent, onBeforeUnmount, onMounted } from 'vue'
import { ref } from 'vue'
import './styles/table.scss'
import './styles/pagination.scss'
import type { OmittedTableProps } from '.'

export type ITableSort = {
  key: string
  order?: 'desc' | 'asc'
  /** 列头过滤态（antd onChange 原样透出，key=column.key||dataIndex，值为数组或 null=已清除） */
  filters?: Record<string, any[] | null>
}

/** 元素纵向 padding + border 占用（clientHeight 含 padding 不含 border，需补齐） */
const verticalBoxExtra = (el: HTMLElement | null | undefined) => {
  if (!el) return 0
  const cs = getComputedStyle(el)
  return (
    (Number.parseFloat(cs.paddingTop) || 0) +
    (Number.parseFloat(cs.paddingBottom) || 0) +
    (Number.parseFloat(cs.borderTopWidth) || 0) +
    (Number.parseFloat(cs.borderBottomWidth) || 0)
  )
}

export default defineComponent({
  name: '',
  props: {
    nativeProps: {
      type: Object as PropType<OmittedTableProps>,
      required: true
    },
    tableStickyTop: Number,
    defaultDescs: {
      type: String,
      default: 'createTime'
    }
  },
  emits: {
    sort: (sorter: ITableSort) => true
  },
  setup(props, { emit, slots }) {
    const containerRef = ref<HTMLElement>()
    const resizeObserver = ref<ResizeObserver>()
    const widthRef = ref(0)
    const heightRef = ref(0)
    /** 是否启用吸顶 thead：仅当 st-body 真正有滚动空间（数据足够多）时才启用 */
    const stickyEnabled = ref(false)

    onMounted(() => {
      resize()
      resizeObserver.value = new ResizeObserver(resize)
      // 必须监听 host（st-table-inner）而非 containerRef（内层 st-table-area）：
      // 内层 area 的高度由 heightRef 自己撑起，视口/布局变化时其尺寸恒定，
      // Observer 收不到通知 → limit 卡死在首屏值（拖窗口/分屏后表格错位留白）。
      // host 的高度由 flex 从视口派生，不受 heightRef 影响，监听它不会正反馈。
      // 与 resize() 内 host 的定义保持一致。
      resizeObserver.value.observe(containerRef.value?.parentElement ?? containerRef.value!)
    })
    onBeforeUnmount(() => {
      resizeObserver.value?.disconnect()
      resizeObserver.value = undefined
    })
    const resize = () => {
      const width = containerRef.value!.offsetWidth
      // 可用高度取外层宿主分配的高度：表体限高后表格总高 ≤ 宿主高度，
      // 滚动只发生在 antd 表体内部（scroll.y），避免多层嵌套滚动条
      const host = containerRef.value?.parentElement
      const height = host?.clientHeight ?? containerRef.value!.offsetHeight
      const header = containerRef.value?.querySelector(`.${PREFIX_CLS}-table-header`) as HTMLElement | null
      const summary = containerRef.value?.querySelector(`.${PREFIX_CLS}-table-summary`) as HTMLElement | null
      const tableWrap = containerRef.value?.querySelector(`.${PREFIX_CLS}-table-wrapper`) as HTMLElement | null
      widthRef.value = width

      // 先判定宿主高度是否被表格自身撑着（页面没给 SearchTable 分配确定高度，
      // 如 cron/series 页）：临时把表格高度归零同帧内探一次，宿主跟着缩即无界链路。
      // 无界链路上任何基于宿主的限高都会自反馈——旧公式扣项写死 24（真实 chrome ~87），
      // 每轮 ResizeObserver 把限高抬高 7.5px，进页面时表格被逐级撑到自然高度以上。
      let hostDependsOnTable = false
      if (host && tableWrap && height > 120) {
        const prevHeight = tableWrap.style.height
        tableWrap.style.height = '0px'
        const collapsedHeight = host.clientHeight
        tableWrap.style.height = prevHeight
        hostDependsOnTable = collapsedHeight < height - 1
      }

      if (hostDependsOnTable) {
        // 无界链路：不限高，表格按自然高度完整渲染，滚动交回页面（同旧行为稳态，无撑高动画）
        stickyEnabled.value = false
        return
      }

      // 有实际可用空间即启用表体内滚；页面级滚动吸附（sticky）另行判断容器是否存在
      stickyEnabled.value = height > 120
      // 扣项必须按实测 chrome 算，不能写固定值：宿主里包着表格自身，
      // 少扣的每一像素都会经 ResizeObserver 正反馈抬高一轮限高。
      // chrome = antd 固定表头 + 底部汇总 + 外层/内层 st-table-inner 的 padding 与 border
      const chrome =
        (header?.offsetHeight ?? 0) +
        (summary?.offsetHeight ?? 0) +
        verticalBoxExtra(host) +
        verticalBoxExtra(containerRef.value?.firstElementChild as HTMLElement | null)
      heightRef.value = Math.max(height - chrome, 0)
    }

    const tableDefaultSortKeys = ['sort', 'createTime', 'updateTime']
    const columnsRef = computed(() => {
      return (props.nativeProps?.columns ?? [])
        .filter((item) => {
          return !item.hidden
        })
        .map((item) => {
          return {
            ...item,
            sorter: item.sorter ?? (tableDefaultSortKeys.includes((item as any).dataIndex) && true),
            sortDirections: item.sortDirections ?? ['descend', 'ascend'],
            defaultSortOrder:
              (item.defaultFilteredValue ?? (item as any).dataIndex === props.defaultDescs) ? 'descend' : undefined
          }
        })
    })

    const dataSourceRef = computed(() => {
      return props.nativeProps?.dataSource ?? []
    })

    const handleChange = (pagination: any, filters: any, sorter: any, context: any) => {
      emit('sort', {
        key: sorter.field,
        order: sorter.order === 'descend' ? 'desc' : sorter.order === 'ascend' ? 'asc' : undefined,
        filters
      })
    }

    return () => {
      const { title, columns, dataSource, ...injectedProps } = props.nativeProps ?? {}
      // 仅在 st-body 真正有滚动空间（数据足够多）时启用 sticky，
      // 否则 antd 会给 thead 加 position: sticky; top: Xpx，
      // 但无滚动容器时 thead 会被永久偏移到 X 像素位置。
      // 另外吸附容器必须真实存在：scroll.y 模式下表头本来就固定在表格顶部，
      // 若 getContainer 回退到一个不滚动的节点，fixed 表头克隆会悬停残影
      //（admin 新布局无 .ice-basic-layout__router-view-content 时曾出现）。
      const stickyContainer = document.querySelector(
        '.ice-basic-layout__router-view-content'
      ) as HTMLElement | null
      const stickyProp =
        stickyEnabled.value && stickyContainer
          ? {
              getContainer: () => stickyContainer,
              offsetHeader: (props.tableStickyTop ?? 0) + 8,
              offsetScroll: 4
            }
          : false
      return (
        <div class="st-table-area" ref={containerRef} data-sticky-top={heightRef.value}>
          <div class="st-table-inner">
            <Table
              sticky={stickyProp}
              rowKey="id"
              columns={columnsRef.value as any}
              data-source={dataSourceRef.value}
              pagination={false}
              bordered
              size="large"
              {...injectedProps}
              scroll={{
                scrollToFirstRowOnChange: true,
                // 页面未声明 scroll.x 时兜底 'max-content'：
                // 让总列宽超容器时在表格区域内横滚（tableLayout 转 fixed），
                // 而不是把 st-body / 页面容器撑出横向滚动
                x: injectedProps?.scroll?.x ?? 'max-content',
                y: stickyEnabled.value
                  ? (injectedProps?.scroll?.y ?? heightRef.value)
                  : undefined
              }}
              onChange={handleChange}
            >
              {{ ...slots }}
            </Table>
          </div>
        </div>
      )
    }
  }
})
