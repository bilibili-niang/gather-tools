import './styles/settings.scss'
import { PREFIX_CLS } from '@pkg/config'
import { ConfigProvider } from 'ant-design-vue'
import message from './components/message'
import Icon from './components/icon'
import InputNumber from './components/inputNumber'
import Slider from './components/slider'

// 不再调用 ConfigProvider.config({ prefixCls })，该 API 在 antd v4 已被弃用。
// prefix 切换统一由 <ConfigProvider prefixCls={PREFIX_CLS}> 在 BaseApp 中提供。
// 这里仅保留运行时占位以兼容仍引用 PREFIX_CLS 的旧模块：
void PREFIX_CLS
void ConfigProvider

export { default as Button } from './components/button/index'

export { default as CollapseCard } from './components/collapseCard/index'

export { default as Menu } from './components/menu/index'
export { default as Input } from './components/input/index'
export { default as List } from './components/list/index'
export { default as Modal } from './components/modal/index'
export { default as ScrollTab, ScrollTabItem } from './components/scrollTab'
export { default as Select } from './components/select'
export { default as TimePicker } from './components/timePicker'
export type { TimePickerProps } from './components/timePicker'
export { default as ThemeSwitch } from './components/themeSwitch'
export { default as Switch } from './components/switch'
export { default as Empty } from './components/empty'
export { default as EmptyImage } from './components/empty/Image'
export { default as Tabs, TabPane } from './components/tabs'
export { default as PropertyTabs } from './components/propertyTabs'
export { default as ScrollContainer } from './components/scrollContainer'
export { default as Tag } from './components/tag'
export { default as JsonView } from './components/json-view'
export { default as Radio } from './components/radio'
// 必须显式导出：否则 Checkbox 会经末尾 export * 裸透传 antd，主题覆盖与 liquid-glass 失效
export { default as Checkbox } from './components/checkbox'
export { default as ColorPicker } from './components/colorPicker'
export { default as UploadImage } from './components/uploadImage'
export { default as ExpandList } from './components/expandList'
export { default as UiAntIcon } from './components/ant-icon'
export { default as Tooltip } from './components/tooltip'
export { default as Card } from './components/card/index'
export { default as Transfer } from './components/transfer/index'
export { default as Table } from './components/table/index'
export { default as Spin } from './components/spin/index'
// 必须显式导出：缺此行 Pagination 会经末尾 export * 裸透传 antd，主题覆盖（style.scss）随之失效
export { default as Pagination } from './components/pagination'

// 必须显式导出：同理遮蔽 export * 的裸透传（时间计算器等日期输入场景）
export { default as DatePicker } from './components/datePicker/index'
export type { DatePickerProps } from './components/datePicker/index'
export { default as Popover } from './components/popover/index'
export { default as UserDropdown } from './components/userDropdown/index'

// antd 官方三语文案包（.docs/11-25 多语言需求）：供 BaseApp ConfigProvider locale 使用
// 走本包转出口，业务代码遵守「只从 @pkg/ui 导入」约束
// 注意：路径必须是 `ant-design-vue/locale/*`（官方包带 d.ts 的出口）。
// 写成 `components/locale/*` 在官方包中不存在，会被 TS 回退解析到 workspace fork
// 的 .ts 源码，把整棵 fork components/ 拖进类型检查（1423 处 strict 错误）。
export { default as antdLocaleZhCN } from 'ant-design-vue/locale/zh_CN'
export { default as antdLocaleEnUS } from 'ant-design-vue/locale/en_US'
export { default as antdLocaleJaJP } from 'ant-design-vue/locale/ja_JP'

export {
  ConfigProvider,
  message,
  Icon,
  InputNumber,
  Slider
}


export const Result = (nodeContent: any) => {
  return nodeContent
}
export * from 'ant-design-vue'

// 装修组件的封装
export { default as DeckImage } from './deck/deckImage'
export { default as DoodleDecorations } from './components/doodle-decorations/index'
export { registerPlugins } from './plugins'

// 交互 composables
export { useCardTilt } from './composables/use-card-tilt'
