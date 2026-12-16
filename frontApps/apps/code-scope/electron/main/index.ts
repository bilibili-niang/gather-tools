/**
 * CodeScope 主进程入口。
 * 职责边界（界面规范 §1）：窗口/IPC/配置/调度——永不执行解析（F6 进程模型）。
 * 安全基线（F4 §4.1/§4.4）：contextIsolation+沙箱+禁 Node、导航与新窗口拦截、
 * 单实例锁；CSP 见 index.html（2026-11-18 复核后移除 unsafe-eval：本项目无 antd/cssinjs，shiki 用 WASM，源码无 eval/new Function）。
 */
import { app, BrowserWindow } from 'electron'
import * as path from 'node:path'
import { AnalyzeManager } from './analyzer'
import { ConfigStore } from './config'
import { registerExportIpc } from './export'
import { registerGovernanceIpc } from './governance'
import { registerDialogHelper, registerIpc } from './ipc'
import { Logger } from './logger'
import { registerMiscIpc } from './misc'
import { registerQueryIpc } from './query'

const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL

let mainWindow: BrowserWindow | null = null
let configStore: ConfigStore
let analyzer: AnalyzeManager
let logger: Logger

function createWindow(): void {
  // F5 windowState：跨会话恢复窗口尺寸/位置（损坏自愈由 ConfigStore 兜底）
  const state = configStore.readProjectState('').values.windowState
  const win = new BrowserWindow({
    width: state.width ?? 1280,
    height: state.height ?? 800,
    x: state.x,
    y: state.y,
    minWidth: 960,
    minHeight: 600,
    title: 'CodeScope',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      // F4 §4.1 六项强制配置
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
    },
  })

  // F4 §4.4：导航与新窗口拦截
  win.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  if (DEV_SERVER_URL) {
    void win.loadURL(DEV_SERVER_URL)
  } else {
    // E2E 冒烟钩子：CODESCOPE_E2E_PROJECT 注入后自动打开指定项目（仅测试用途）
    const e2eProject = process.env.CODESCOPE_E2E_PROJECT
    void win.loadFile(path.join(__dirname, '../../dist/index.html'), {
      search: e2eProject ? `e2eProject=${encodeURIComponent(e2eProject)}` : undefined,
    })
  }

  win.once('ready-to-show', () => {
    // 彻底移除原生菜单栏（应用自绘工具栏，Menu 为 null 同时解除 Alt 唤起）
    win.setMenu(null)
    win.show()
    console.log('[codeScope] window ready')
  })

  // F5 §7.3：窗口状态即时持久化（关闭/移动/缩放节流写）
  const saveState = (): void => {
    if (!win.isDestroyed()) {
      const bounds = win.getBounds()
      configStore.writeProjectState('', {
        ...configStore.readProjectState('').values,
        windowState: { ...bounds, maximized: win.isMaximized() },
      })
    }
  }
  win.on('close', saveState)

  mainWindow = win
}

// F6 §5：单实例锁
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(() => {
    configStore = new ConfigStore(app.getPath('userData'))
    // F3 日志系统：统一落盘（脱敏上下文含用户目录；项目根在 openProject 时 setProjectRoot）
    logger = new Logger(app.getPath('userData'), {
      homeDir: app.getPath('home'),
      projectRoot: configStore.readSettings().values.lastOpenDir || undefined,
    })
    logger.setLevel(configStore.readSettings().values.logLevel)
    logger.info('main', `CodeScope 启动 v${app.getVersion()}`)
    analyzer = new AnalyzeManager(path.join(__dirname, '../workers/analyzer.worker.js'))

    // engine:health 事件 → 渲染层（F6 §6 恢复 Banner 数据源）
    analyzer.on('health', (state, info) => {
      mainWindow?.webContents.send('engine:health', { state, ...info })
    })
    // 分析进度转发渲染层（A2 §6）
    analyzer.on('progress', (jobId, progress) => {
      mainWindow?.webContents.send(`analyze:progress:${jobId}`, progress)
    })
    analyzer.on('finished', (jobId, result) => {
      mainWindow?.webContents.send(`analyze:finished:${jobId}`, { jobId, result })
    })

    registerIpc({
      configStore,
      analyzer,
      getMainWindow: () => mainWindow,
    })
    registerQueryIpc({
      getAnalyzer: () => analyzer,
      getProjectRoot: () => analyzer.lastProjectRoot,
      readIssueMarks: (projectRoot) => configStore.readProjectState(projectRoot).values.issueMarks as Record<string, { status?: string }>,
    })
    registerExportIpc({ getAnalyzer: () => analyzer })
    registerGovernanceIpc({ configStore })
    const misc = registerMiscIpc({ configStore, logger })
    registerDialogHelper(() => mainWindow)

    createWindow()

    // F1 §4 启动静默检查：仅打包版 + 开关开启时（dev 零出网）；有新版推渲染层状态栏提示
    if (app.isPackaged && configStore.readSettings().values.autoCheckUpdate) {
      void misc.checkForUpdate({ force: false }).then((result) => {
        if (result.status === 'available' && result.latestVersion) {
          mainWindow?.webContents.send('update:available', result.latestVersion)
        }
      })
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
