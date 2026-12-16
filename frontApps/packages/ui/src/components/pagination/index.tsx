// 分页器 thin wrapper：antd CSS-in-JS 的 colorPrimary 不随主题色选择器（--ice-color-primary）联动，
// 缺这个封装时 lib.ts 的 export * 兜底会裸透传 antd Pagination，强调色恒为默认蓝。
// 主题统一在 style.scss 以变量覆盖，组件行为不改动。
import { Pagination as AntPagination } from 'ant-design-vue'
import './style.scss'

export default AntPagination
