/**
 * admin Electron 主进程
 *
 * 极简版(2026-09-16):只打包前端壳,后端走生产网关（2026-12-09 起为 DNS-only 直连域 play.fight4beauty.com）
 * 不打包 crossPlatformBackend(避免后端更新拖慢客户端发版;后端独立演进)
 *
 * 范式参考: file-manager 应用已移除（历史实现可溯 git 历史）
 */

const { app, BrowserWindow, ipcMain, shell } = require('electron')
const path = require('path')

// 避免日志管道断开导致主进程崩溃
const isBrokenPipeError = (error) =>
  Boolean(error && (error.code === 'EPIPE' || String(error.message || '').includes('EPIPE')))

process.stdout?.on?.('error', (error) => {
  if (!isBrokenPipeError(error)) throw error
})
process.stderr?.on?.('error', (error) => {
  if (!isBrokenPipeError(error)) throw error
})

process.on('uncaughtException', (error) => {
  if (isBrokenPipeError(error)) return
  console.error('[uncaughtException]', error)
})
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason)
})

let mainWindow = null

// 窗口控制:持久化到 localStorage(主进程只读最近一次 bounds,跨会话恢复通过前端)
const WINDOW_DEFAULTS = {
  width: 1440,
  height: 900,
  minWidth: 1024,
  minHeight: 600
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: WINDOW_DEFAULTS.width,
    height: WINDOW_DEFAULTS.height,
    minWidth: WINDOW_DEFAULTS.minWidth,
    minHeight: WINDOW_DEFAULTS.minHeight,
    frame: false,
    thickFrame: true,
    title: '攒点工具',
    backgroundColor: '#0f1419',
    show: false, // ready-to-show 后再显示,避免白屏闪烁
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      spellcheck: false
    }
  })

  // 开发期:连 vite dev server(端口 3300)
  // 生产期:loadFile dist/index.html
  if (!app.isPackaged) {
    await mainWindow.loadURL('http://localhost:3300')
  } else {
    await mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'))
  }

  // ready-to-show 后再显示(避免白屏)
  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  // 开发期自动开 DevTools
  if (!app.isPackaged && process.env.ADMIN_ELECTRON_DEVTOOLS !== 'false') {
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  }

  // 外链用系统浏览器打开,不在 Electron 内打开
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url)
      return { action: 'deny' }
    }
    return { action: 'allow' }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  // F12 / Ctrl+Shift+I 切换 DevTools
  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type !== 'keyDown') return
    if (
      input.key === 'F12' ||
      (input.control && input.shift && (input.key === 'I' || input.key === 'i'))
    ) {
      if (mainWindow?.webContents.isDevToolsOpened()) {
        mainWindow.webContents.closeDevTools()
      } else {
        mainWindow.webContents.openDevTools({ mode: 'detach' })
      }
    }
  })
}

app.whenReady().then(async () => {
  await createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

// ============================================================================
// IPC:窗口控制
// ============================================================================
ipcMain.handle('get-app-version', () => app.getVersion())
ipcMain.handle('get-app-name', () => app.getName())

ipcMain.handle('window-minimize', () => {
  mainWindow?.minimize()
})

ipcMain.handle('window-maximize', () => {
  if (!mainWindow) return
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize()
  } else {
    mainWindow.maximize()
  }
})

ipcMain.handle('window-close', () => {
  mainWindow?.close()
})

ipcMain.handle('window-is-maximized', () => Boolean(mainWindow?.isMaximized()))

// 外链打开
ipcMain.handle('open-external', async (_event, url) => {
  if (typeof url !== 'string') return { success: false }
  if (!/^https?:\/\//.test(url)) return { success: false }
  await shell.openExternal(url)
  return { success: true }
})
