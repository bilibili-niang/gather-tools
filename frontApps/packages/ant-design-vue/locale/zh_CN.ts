// 官方包同名路径兼容层：ant-design-vue/locale/zh_CN
// 本 fork 的 locale 实现位于 components/locale/，此转发让 Vite（不读 tsconfig paths、
// 从 workspace fork 解析）与官方 d.ts 出口路径对齐，避免深路径解析到源码树。
export { default } from '../components/locale/zh_CN'
