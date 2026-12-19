---
name: bug-investigation
description: 复杂 bug 的系统化调查流程。Invoke when 用户说"这个 bug"/"复现"/"为什么报错"/"诡异"/"间歇性" after 静态分析失败. 借鉴 TRAE-debugger: 假设→插桩→复现→分析→修复→验证,生成公开入库前已脱敏的 debug-<调查编号>.md。
---

# bug-investigation（复杂 bug 调查）

## When to use

- 静态分析（grep / 读代码）**无法定位**的 bug
- 间歇性 / 偶发性 bug
- 跨包/跨端（前后端、桌面端、小程序）bug
- 用户说"复现不出来"/"诡异"/"时好时坏"
- 报错信息不明确

## When NOT to use

- 静态分析已能定位的简单 bug（直接改 + 走 `implementation-guide`）
- 需求变更（不是 bug）

## Source of truth

- AGENTS.md §7-§9（前后端核心规则）
- `skills/docs-convention`（公开仓库隐私红线）
- `skills/implementation-guide`

## 公开仓库脱敏要求

调查记录一旦进入 `.docs/` 或 `skills/`，即视为公开材料。粘贴控制台、网络请求、后端日志、堆栈、截图前必须先脱敏：

- 移除 `Authorization`、`Cookie`、`Set-Cookie`、`Blade-Auth`、业务 token、ticket、state；
- 隐藏用户 ID、手机号、邮箱、真实姓名、私人账号和上传资料；
- 不贴真实服务器 IP、内部域名、SSH 地址、部署目录、数据库连接串；
- 截图隐藏浏览器地址栏、账号头像、用户资料和敏感弹窗；
- 只保留错误类型、状态码、接口路径、操作步骤和必要技术结论；
- 含生产账号、备份、审计、密钥前缀的原始日志只留本地，不入库。

## 6 步调查法（借鉴 TRAE-debugger）

### Step 1. 假设（Hypothesis）

- 列出 3-5 个可能原因
- 按概率从高到低排序
- 每个假设要可证伪

例：
```
1. (高) 表格 <thead> sticky 偏移 → 当数据少时位置错乱
2. (中) antd `scroll.y` 默认值与容器高度冲突
3. (低) Vue 异步组件加载时序问题
```

### Step 2. 插桩（Instrument）

- 加 `console.log` / `debugger` / 断点
- 记录关键变量：滚动条状态、容器尺寸、组件 props
- **最小侵入** —— 不要改业务逻辑

### Step 3. 复现（Reproduce）

- 找到**最小复现条件**：
  - 浏览器 / 版本
  - 操作系统
  - 数据量（条数）
  - 视口尺寸
  - 操作路径
  - 不记录账号、token、内部地址等敏感复现信息
- **可重复 100%** 才好修

### Step 4. 分析（Analyze）

- 对比"正常 vs 异常"状态
- 找**最小差异**
- 回溯到第一处异常点
- 读源码确认行为

### Step 5. 修复（Fix）

- 改最小代码
- 解释为什么这样改（不止"改对了"）
- 考虑副作用

### Step 6. 验证（Verify）

- 复现条件**不再触发** bug
- 相关功能**无回归**
- 加测试用例（防回归）

## 调试技巧速查

| 工具 | 用途 |
|------|------|
| `console.log` | 通用 |
| `debugger` | 断点 |
| Vue Devtools | 组件树 / props / 事件 |
| React DevTools | 同上 |
| `Performance` 面板 | 性能 / 卡顿 |
| `Network` 面板 | 接口 / 资源 |
| MCP Playwright | 浏览器自动化（登录态保持、跨页面） |

## 跨端 bug 特别提示

| 端 | 特别工具 |
|----|---------|
| Web | 浏览器 DevTools + Vue Devtools |
| 小程序 | 微信开发者工具 / Taro 调试 |
| 桌面端 | Electron DevTools |
| 后端 | Node Inspector / 进程日志 |

## 记录：debug-<调查编号>.md

调查过程沉淀为公开入库前已脱敏的文档：

```markdown
# Bug 调查：<标题>

> 调查编号: <脱敏编号>
> 日期: YYYY-MM-DD
> 报告人: <角色或 AI 助手>

## 现象

<用户反馈 / 截图 / 报错>

## 复现条件

- 浏览器：Chrome 126
- 操作系统：Windows 11
- 步骤：...

## 假设

1. (高) ...
2. (中) ...
3. (低) ...

## 调查过程

### Step 1. 假设
### Step 2. 插桩
### Step 3. 复现
### Step 4. 分析
### Step 5. 修复
### Step 6. 验证

## 根因

<一句话>

## 修复方案

<代码 diff + 解释>

## 验证

- 复现条件不再触发 ✅
- 相关功能无回归 ✅
- 已加测试用例 ✅

## 预防

<如何避免类似 bug>
```

## Checklist

- [ ] 列出 3-5 个假设
- [ ] 找到最小复现条件
- [ ] 找到最小差异点
- [ ] 修复改最小代码
- [ ] 验证不触发 + 无回归
- [ ] 加防回归测试
- [ ] 日志、请求头、截图和代码 diff 已脱敏
- [ ] 写 `debug-<调查编号>.md`

## 真实范例

### 调查案例：useSearchTable 表头偏移

- 现象：表格数据少时表头跑到中间
- 假设：
  1. (高) antd `sticky` prop 无条件加 `position: sticky`
  2. (中) `scroll.y` 默认值错误
  3. (低) CSS 变量覆盖
- 调查：
  - 插桩：监听 `st-body.scrollHeight` 与 `clientHeight`
  - 复现：数据 ≤ 3 条时表头偏移
  - 分析：`sticky` 配置触发 CSS `position: sticky; top: 148px`
  - 修复：检测到无滚动条时禁用 `sticky` + 省略 `scroll.y`
  - 验证：3 条数据不偏移 + 50 条数据吸顶正常
- 根因：antd 4 Table 的 `sticky` prop 在无滚动条时仍生效

## 常见错误

| 错误 | 修复 |
|------|------|
| 没列出假设直接试 | 必须先列 3-5 个假设 |
| 改了一大堆碰运气 | 改最小代码，解释原因 |
| 修完不复现 | 必须 100% 复现 → 100% 不复现 |
| 不加防回归测试 | 必加单测 |
| 调查过程不记录 | 写 `debug-<sessionId>.md` |
