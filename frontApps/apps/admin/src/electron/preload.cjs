/**
 * admin Electron preload
 *
 * 极简暴露:isElectron 标志 + 窗口控制 + 外链打开 + 应用信息
 * 其他能力(API 调用 / 文件操作 / 剪贴板)走 Web 现有 REST / 浏览器 API,
 * 不需要额外 IPC(范式参考已移除的 file-manager 应用,但精简到最少)
 */

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  // 环境标志(前端可据此跳过 Vercel Analytics 等 Web 专属埋点)
  isElectron: true,

  // 应用信息
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getAppName: () => ipcRenderer.invoke('get-app-name'),

  // 窗口控制
  windowMinimize: () => ipcRenderer.invoke('window-minimize'),
  windowMaximize: () => ipcRenderer.invoke('window-maximize'),
  windowClose: () => ipcRenderer.invoke('window-close'),
  windowIsMaximized: () => ipcRenderer.invoke('window-is-maximized'),

  // 外链打开(浏览器侧 window.open 在 Electron 默认被拦截)
  openExternal: (url) => ipcRenderer.invoke('open-external', url)
})
