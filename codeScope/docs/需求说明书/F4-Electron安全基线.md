# 需求说明书 F4 · Electron 安全基线

> 日期：2026-09-12
> 作者：ZCode（AI 辅助整理；Winston 主笔 / Amelia 双签）
> 状态：草稿
> 需求 ID：F4（**P0 · M1 MVP · 发布门槛**）｜ 对标：Electron 官方安全检查清单
> 关联页面：无 UI——本需求是架构级强约束，所有涉及 IPC/文件读取的需求（A1/D3/F5/F6）的实现不得违背本文

## 1. 需求背景与目标

1. 本产品要**读用户任意目录的文件**（A1）并暴露文件内容（D3）——这是 Electron 应用里攻击面最大的一类能力。派对评审中 Winston 判定：安全基线不是需求，是发布门槛，缺失即不具备发布资格。
2. 威胁模型（明确防什么）：① 渲染层被注入后经 IPC 越权读盘/执行；② 恶意项目内容在渲染层获得执行能力（XSS → RCE）；③ 导航劫持/协议滥用；④ 更新包被替换。
3. 目标：Electron 官方安全建议 checklist 全项通过；IPC 攻击面收敛到白名单；任何渲染层漏洞不可达文件系统任意读与命令执行。

## 2. 范围

- **包含**：BrowserWindow 安全配置；preload contextBridge 最小 API 面；IPC 通道白名单与入参校验；CSP；导航与窗口创建拦截；文件读取的项目边界约束（D3 §8 的引擎侧依据）；更新包完整性（联动 F1）。
- **不包含**：代码签名与公证（分发模式决策后由 F1 承接）；用户数据加密存储（本地明文为"纯本地"承诺覆盖，A3 已声明）。
- **后续**：自动化安全回归（electron 安全 lint 集成 CI）。

## 3. 涉及页面与入口

无 UI。唯二可感知点：① 非法 IPC 调用静默拒绝并记日志（F3），用户无感；② P3 隐私页签（E5）的"网络请求清单"与本需求的能力清单同源（见 §7）。

## 4. 页面与功能规格（控件级）

无新增控件。**架构约束规格**（等价于"控件规格"的引擎侧规格，逐条可验收）：

### 4.1 BrowserWindow 配置（强制项，逐条硬编码）

| 配置 | 值 | 理由 |
|------|-----|------|
| `contextIsolation` | `true` | 渲染层与 Node 隔离，注入不可达 API |
| `nodeIntegration` | `false` | 渲染层无 Node 能力 |
| `sandbox` | `true` | 渲染进程沙箱化 |
| `webSecurity` | `true`（默认，禁覆盖） | 同源策略 |
| `enableRemoteModule` | 不使用（`@electron/remote` 禁引入） | 已废弃且扩大攻击面 |
| `devTools` | 生产构建禁用（`app.isPackaged` 判断）；开发环境放行 | 调试与发布分离 |

### 4.2 preload · contextBridge 最小 API 面

渲染层**只能**看到 `window.codeScope` 一个命名空间，方法即 IPC 白名单的镜像：

```typescript
// preload 暴露面（全量，禁止运行时动态扩展）
window.codeScope = {
  project:  { open(), close(), inspect() },                  // A1
  analyze:  { start(), cancel(), onProgress(), onFinish() }, // A2/B3
  issues:   { query(), summary(), flags() },                 // B3/D1/D2
  graph:    { query(), symbols(), neighborhood() },          // C1/C2
  file:     { read() },                                      // D3（越界拒绝在主进程）
  refs:     { query() },                                     // B2
  index:    { info(), clear() },                             // A3
  config:   { get(), set(), onChange() },                    // F5
  system:   { openExternal(), openPath(), showItemInFolder() } // D3/F1（受限见下）
}
```

`system.openPath/openExternal` 受限规则：openPath 仅接受**当前项目目录内**路径且扩展名在文本白名单（D3 §9）；openExternal 仅接受 `https:` 协议 URL（禁 file:/javascript:/自定义协议）。

### 4.3 IPC 通道校验（主进程侧）

| 规则 | 规格 |
|------|------|
| 通道白名单 | 主进程 ipcMain 仅注册 §4.2 镜像的通道；未注册通道一律拒绝并记 F3 日志（含调用参数摘要） |
| 入参校验 | 每个通道入参经 zod schema 校验（zod 已是后端项目惯例，同构复用）；校验失败 → 拒绝 + 日志 |
| 路径类入参 | 统一经 `path.resolve` 规范化后断言在项目目录内（防 `../` 穿越与符号链接逃逸：额外 `fs.realpath` 比对） |
| 返回值 | 主进程返回数据不得包含函数/原型对象（纯 JSON 可序列化） |

### 4.4 CSP 与导航拦截

| 规则 | 规格 |
|------|------|
| CSP（生产） | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:`——G6/shiki 无外部资源依赖，全离线 |
| will-navigate | 渲染层任何导航尝试 → `event.preventDefault()`（SPA 内部路由走 history API 不受影响） |
| setWindowOpenHandler | 一律拒绝新窗口；需要外部浏览器的（F1 下载页）走 `shell.openExternal` 白名单 |
| 协议注册 | 仅 `file:`（本地渲染资源，打包后为自定义协议 app://）+ `devtools:`（开发态） |

## 5. 交互流程与状态机

无用户交互流程。安全事件处理流（对 F3 日志）：

```
非法 IPC / 越界路径 / 校验失败 → 拒绝执行 → 记安全日志（type=security, 通道, 参数摘要, 时间）
  → 同类事件 1 分钟内 >10 次 → 一次性 Toast「检测到异常操作已拦截」（提示可能的外部注入探测）
```

## 6. 引擎契约（IPC）

本需求**定义** IPC 安全层而非新增业务通道；契约见 §4.2/§4.3。附加一条元约定：**所有需求说明书中新增 IPC 通道时，必须同步在本文 §4.2 白名单与 zod schema 清单登记**——文档评审时检查项。

## 7. 数据模型

安全能力与网络行为清单（E5 隐私页签直接引用）：

| 能力 | 网络行为 |
|------|---------|
| 文件读取/解析/索引 | 无 |
| 图与清单渲染 | 无 |
| 更新检查（F1，M2） | 仅 `https` HEAD 请求至发布源；不发任何本机数据 |
| 崩溃/日志（F3） | 纯本地文件，无上报 |

## 8. 边界与异常

| 场景 | 期望行为 |
|------|---------|
| 渲染层尝试 `window.require` / 访问 Node | 不存在（contextIsolation）——编译期就不可写 |
| IPC 参数伪造（越界路径/非法类型） | zod + realpath 双层拒绝 + 安全日志 |
| 项目目录内含符号链接指向外部 | realpath 比对后按真实目标判界：目标在项目外 → 拒绝读取 |
| 恶意项目文件内容含 `<script>` | 内容以纯文本/高亮 token 渲染（shiki 输出转义 HTML），永不经 `innerHTML` 直插 |
| devTools 被生产用户强行开启 | 生产构建禁用；无崩溃 |
| Electron CVE 通报 | 依赖更新走 F1 的版本策略；重大 CVE 加急发版（流程项，非代码项） |

## 9. 风险与应对

| 风险 | 应对 |
|------|------|
| 沙箱模式与部分 Node 依赖冲突（better-sqlite3 等在 renderer 不可用） | 架构本就要求重活全在主进程/worker（总纲 §3），渲染层零原生依赖——冲突在设计上不存在 |
| 白名单清单与实现漂移 | §4.2 白名单即 preload 源码的文档镜像；CI 中 grep 校验 preload 暴露面与本文清单一致 |
| 校验层拖慢 IPC（大图数据） | zod 仅校验**入参**（小对象）；返回值免校验（主进程为可信侧） |

## 10. 验收标准（发布门槛，Winston/Amelia 双签）

- [ ] §4.1 六项 BrowserWindow 配置逐项代码审查通过（含"生产禁 devTools"实测）。
- [ ] 渗透自测 5 项全拦：越界路径 `../`、符号链接逃逸、未注册通道、非法类型参数、openExternal 非法协议。
- [ ] preload 暴露面与本文清单 diff 为空（CI 脚本）。
- [ ] CSP 生效验证：生产包中注入内联脚本不执行。
- [ ] E5 隐私页签能力清单与本文 §7 一致。
- [ ] 恶意样例项目（含 XSS 内容文件）全流程无执行路径。
