# Spec: setting.json 持久化与跨进程写合并

## 背景

`setting.json`（`{HOME}/.zcode/v2/setting.json`）由 Electron main 与 host 两个进程各自持有
`createSettingService()` 实例并发读写。历史上 `writeSettings` 的读取（RMW 的 R）发生在
写锁（`acquireFileLock`）之外，锁只覆盖写入段，两个进程的 read→write 交错时会用锁外
旧快照整块覆盖对方刚写入的字段（实测丢 `dataBaseDir`，设置页数据存储路径来回跳变）。

## 所有者与不变量

- **所有者**：`setting.json` 的持久化由 `settingService.writeSettings` 唯一收口；
  main 与 host 均为合法并发写者，不允许绕过 `enqueueSettingsWrite` 直接写该文件。
- **不变量**：任一次 `update(patch)` 落盘后，除 patch 显式携带的字段外，其余字段必须保持
  磁盘上的最新值——合并基准取**写锁内的最新文件内容**，不允许使用锁外读取的快照。
- `recentProjects` 的去重与上限截断仍在锁外基于尽力而为的读取完成（仅主窗口写，无竞争方），
  属于优化而非正确性依赖。

## 事件顺序

```
调用方 update(patch)
  → enqueueSettingsWrite（进程内串行队列）
  → 锁外 readSettings()      // 仅用于 expectedAccountSettings 校验等尽力而为输入
  → writeSettings(patch)
      → acquireFileLock(settingsFile)
      → 锁内重读磁盘最新内容（readSettingsWithMeta）
      → persisted = { ...legacyRollbackFields, ...latestOnDisk, ...patch }
      → 原子 rename 落盘
      → releaseLock
```

## 失败语义

- 锁内重读遇到 ENOENT：以默认设置作为基准（与首次写一致）。
- 锁内重读遇到解析失败：沿用既有坏文件隔离（quarantine）策略，以默认设置为基准，
  本次 patch 字段仍落盘。
- `shouldCommit()` 为 false（写队列代次过期）：放弃本次写，不落盘。

## 迁移边界

`desktopWindowSize` 字段在 schema 中保留（旧 setting.json 兼容读取），但 setting.json
不再有该字段的写入方；窗口几何的持久化归 main 所有（见
`packages/desktop/specs/window-state.md`）。
