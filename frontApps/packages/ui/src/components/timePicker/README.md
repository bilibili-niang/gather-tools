# TimePicker

`@pkg/ui` 的时间选择器二次封装，基于本地 ant-design-vue fork，提供与 ICE 主题一致的输入框和下拉面板样式。

## 使用

```tsx
import { TimePicker } from '@pkg/ui'

<TimePicker
  format="HH:mm"
  valueFormat="HH:mm"
  value={startTime.value}
  onChange={(value: string | null) => {
    startTime.value = value || ''
  }}
/>
```

## 约定

- 组件透传 ant-design-vue `TimePicker` 的 props、attrs、slots 与事件。
- 业务页面必须显式声明 `format` 和 `valueFormat`，避免公共组件绑定具体业务时间格式。
- 需要字符串值时，传入相同的 `format` 与 `valueFormat`。
- 业务应用仅从 `@pkg/ui` 导入，不直接导入 `ant-design-vue`。
