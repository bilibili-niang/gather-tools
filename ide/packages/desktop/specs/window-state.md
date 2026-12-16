# Spec: 桌面窗口几何持久化（window-state.json）

## 背景

窗口尺寸/最大化状态原先是 `setting.json`（AppSettings.desktopWindowSize）的一个字段，
由 main 进程随窗口 resize 防抖写入。setting.json 的合法写者是 host（用户偏好），
main 的高频 RMW 与 host 并发时依赖 settingService 的跨进程合并（见
`packages/services/specs/settings-persist.md`）。窗口几何是 main 的职责状态
（Main 负责窗口、原生操作），不应进入 setting.json 的写路径。

## 所有者

- **唯一所有者：Electron main**；持久化文件 `{userData}/window-state.json`。
- host / renderer 不读不写该文件与该字段；`AppSettings.desktopWindowSize` schema
  字段保留，仅作为旧数据迁移源，不再有写入方。

## 事件顺序

```
启动: main bootstrap（host 启动前）
  → readDesktopWindowStateFileSync(userData)
      ├─ 文件存在 → clamp 后作为 currentDesktopWindowSize
      └─ 不存在  → 回退 bootstrapSettings.desktopWindowSize（旧 setting.json 值）
                    并异步写入 window-state.json 完成一次性迁移
窗口 resize（防抖 250ms）/ maximize / unmaximize
  → currentDesktopWindowSize = state（内存）
  → writeDesktopWindowStateFile(userData, state)（锁内原子写）
```

## 失败语义

- window-state.json 解析失败：视为不存在，回退默认尺寸；下次成功写覆盖。
- 运行期写失败：仅记日志，不影响窗口生命周期（退出屏障期间不排队新的写入，
  沿用 `attachDesktopWindowSizePersistence` 现有约定）。
