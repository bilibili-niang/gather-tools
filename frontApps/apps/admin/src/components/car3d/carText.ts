/**
 * car3d 数据字典文本助手
 *
 * 数据字典对象（CarColor / DoorConfig / LightConfig / Hotspot / specs 子对象）
 * 保留中文字段作数据与兜底；AJ 批为其追加 `<field>Key`（稳定 id 命名的 i18n key）。
 * 本助手优先解析 `<field>Key`，缺失时回退中文字段，保证 key 落地前行为不变、
 * 类型层面无需提前声明新字段（结构类型兼容）。
 */
type DictItem = Record<string, unknown>

/**
 * 读取字典项某字段的展示文本：存在 `<field>Key` 走 t()，否则回退中文字段。
 * @param item 字典项对象
 * @param field 中文字段名（如 'name' / 'label' / 'title'）
 * @param t i18n 解析函数
 */
export const carText = (
  item: DictItem | null | undefined,
  field: string,
  t: (key: string) => string,
): string => {
  if (!item) return ''
  const key = item[field + 'Key']
  if (typeof key === 'string' && key) return t(key)
  const value = item[field]
  return typeof value === 'string' ? value : ''
}
