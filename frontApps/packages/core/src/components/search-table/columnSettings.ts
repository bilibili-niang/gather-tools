import { computed, ref, type Ref } from 'vue'
import { columnKeyOf, loadHiddenColumns, saveHiddenColumns } from './utils'

/** 可配置列的最小形状（来自表格 columns 定义） */
interface SettingsColumnLike {
  dataIndex?: any
  key?: any
  title?: any
  fixed?: boolean
}

/**
 * 动态展示列（columnSettings + tableKey 开启）：勾选持久化 localStorage。
 * 从 SearchTable 抽离的纯逻辑段（.docs/11-12/代码审查问题修复需求.md P7）：
 * 存隐藏键而非可见键——新增列默认可见、删除列保存时自清理；
 * fixed 列（如操作列）不可隐藏，仅剩最后一列可见时该列禁选（防清空）。
 */
export const useColumnSettings = (options: {
  /** 功能开关（含 tableKey 有效性与 columnSettings prop 判定） */
  enabled: () => boolean
  /** localStorage 持久化键（config.key） */
  tableKey: () => string | undefined
  /** 原始列清单（组件内 computed） */
  tableColumns: Ref<SettingsColumnLike[]>
}) => {
  const columnSettingsEnabled = computed(() => options.enabled())
  const hiddenColumnKeys = ref<string[]>(
    columnSettingsEnabled.value ? loadHiddenColumns(options.tableKey() as string) : []
  )
  /** 可配置的列清单（来自原始 columns；fixed 列如操作列不可隐藏） */
  const columnSettingsList = computed(() => {
    if (!columnSettingsEnabled.value) return []
    return options.tableColumns.value
      .filter(col => col.dataIndex !== undefined || col.key !== undefined)
      .map(col => ({
        key: columnKeyOf(col),
        title: typeof col.title === 'string' && col.title ? col.title : columnKeyOf(col),
        fixed: !!col.fixed
      }))
  })
  /** Select 选项：fixed 列禁选；仅剩最后一列可见时该列禁选（防清空） */
  const columnSettingsOptions = computed(() => {
    const visibleCount = columnSettingsList.value.length - hiddenColumnKeys.value.length
    return columnSettingsList.value.map(col => {
      const visible = !hiddenColumnKeys.value.includes(col.key)
      return {
        label: col.title,
        value: col.key,
        disabled: col.fixed || (visible && visibleCount <= 1)
      }
    })
  })
  const visibleColumnKeys = computed(() =>
    columnSettingsList.value.filter(c => !hiddenColumnKeys.value.includes(c.key)).map(c => c.key)
  )
  const setVisibleKeys = (keys: any) => {
    const next = new Set<string>(Array.isArray(keys) ? keys.map(String) : [])
    hiddenColumnKeys.value = columnSettingsList.value.filter(c => !next.has(c.key)).map(c => c.key)
    saveHiddenColumns(options.tableKey() as string, hiddenColumnKeys.value)
  }

  return {
    columnSettingsEnabled,
    /** 隐藏键清单（computedColumns 过滤隐藏列时消费） */
    hiddenColumnKeys,
    columnSettingsOptions,
    visibleColumnKeys,
    setVisibleKeys
  }
}
