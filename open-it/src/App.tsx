import { defineComponent, onMounted, ref, watch } from 'vue'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { Transition } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { openFilePath } from '@/composables/useFileOpen'
import { restoreLastSession, saveSession } from '@/composables/useSessionRestore'
import { takeStartupFiles } from '@/services/bridge'
import TitleBar from './app/TitleBar/TitleBar'
import HomeView from './home/HomeView'
import ViewerHost from './viewers/ViewerHost'
import { useTabsStore } from './stores/tabs'
import { bestForegroundOn } from './utils/contrast'
import { track } from './utils/telemetry'
import Palette from './app/Palette/Palette'
import './app/app.scss'

export default defineComponent({
  name: 'App',
  setup() {
    const settings = useSettingsStore()
    const tabs = useTabsStore()

    // 命令面板/快速切换（PRD §3.7 v1.5）：useShortcuts 分发事件，实例挂壳层
    const paletteMode = ref<'commands' | 'switch' | null>(null)
    function onPalette(e: Event): void {
      paletteMode.value = (e as CustomEvent<'commands' | 'switch'>).detail
    }
    function closePalette(): void {
      paletteMode.value = null
    }
    window.addEventListener('openit/palette', onPalette)
    window.addEventListener('openit/esc', closePalette)

    // 主题：system 跟随系统，手动直接切 data-theme
    const media = window.matchMedia('(prefers-color-scheme: dark)')

    function applyTheme(): void {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      // ADR-012 双槽消费方（TextView）按外壳明暗取槽
      window.dispatchEvent(new CustomEvent('openit/theme-changed', { detail: { dark } }))
    }

    // 外观三应用（主题文档 §2.4 通路）：缩放/连字走 CSS 变量，动效走 data-motion 属性
    function applyAppearance(): void {
      // 自定义取色（主题文档 §3.5）：单色覆盖明暗两套预设，文字色按对比度自动取黑/白
      if (settings.accent) {
        document.documentElement.style.setProperty('--oi-accent', settings.accent)
        const rgb = settings.accent
        const r = parseInt(rgb.slice(1, 3), 16)
        const g = parseInt(rgb.slice(3, 5), 16)
        const b = parseInt(rgb.slice(5, 7), 16)
        document.documentElement.style.setProperty('--oi-accent-weak', `rgba(${r}, ${g}, ${b}, 0.12)`)
        document.documentElement.style.setProperty('--oi-accent-contrast', bestForegroundOn(settings.accent).color)
      } else {
        document.documentElement.style.removeProperty('--oi-accent')
        document.documentElement.style.removeProperty('--oi-accent-weak')
        document.documentElement.style.removeProperty('--oi-accent-contrast')
      }
      document.documentElement.style.setProperty('--oi-zoom', String(settings.zoom / 100))
      document.documentElement.style.setProperty('--oi-ligatures', settings.ligatures ? 'normal' : 'none')
      const reduced =
        settings.motion === 'reduced' ||
        (settings.motion === 'system' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      document.documentElement.dataset.motion = reduced ? 'reduced' : 'full'
    }

    // tab 切换埋点（诊断用）+ 滑动方向（索引增→左滑，减→右滑；首页视为索引 -1）
    const slideName = ref('slide-left')
    function indexOfId(id: string | null): number {
      if (!id) return -1
      return tabs.tabs.findIndex((t) => t.id === id)
    }

    function reopenLastClosed(): void {
      const closed = tabs.popClosed()
      if (closed) void openFilePath(closed.path)
    }

    // 会话持久化 timer（watch 回调与关闭 flush 共用）
    let saveTimer: number | undefined

    onMounted(() => {
      applyTheme()
      applyAppearance()
      media.addEventListener('change', applyTheme)
      // 旅程 B：拖 N 个文件进窗口 = 多标签（onDragDropEvent 的 drop 载荷是绝对路径数组）
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (event.payload.type === 'drop') {
            for (const path of event.payload.paths) {
              void openFilePath(path)
            }
          }
        })
        .then((unlisten) => {
          window.addEventListener('beforeunload', () => unlisten())
        })
      // 旅程 A：单实例转发（ADR-004）——二次启动的文件路径事件
      void listen<string[]>('openit/open-paths', (event) => {
        for (const path of event.payload) {
          void openFilePath(path)
        }
      })

      // 首启动 argv 文件（冷启动双击关联文件）：拉取模型（竞态修复 2026-10-26）——
      // Rust setup 存 state，此处监听注册完成后主动取走，emit 丢事件问题不复存在；
      // 有 argv（双击关联文件/拖开）→ 只开 argv 不恢复会话；无 argv → 回显上次会话
      void takeStartupFiles().then(async (files) => {
        if (files.length > 0) {
          for (const path of files) {
            void openFilePath(path)
          }
          return
        }
        await restoreLastSession({ enabled: settings.restoreSession })
      })

      // 会话持久化：标签集/激活态变化 debounce 400ms 落库（硬退最多丢 400ms 内的变更），
      // 关闭请求时立即 flush 再放行关闭
      watch(
        () => [tabs.tabs.map((t) => t.path).join('\n'), tabs.activeId] as const,
        () => {
          if (saveTimer !== undefined) window.clearTimeout(saveTimer)
          saveTimer = window.setTimeout(() => {
            void saveSession(tabs.tabs, tabs.activeId)
          }, 400)
        },
      )
      void getCurrentWindow()
        .onCloseRequested(async () => {
          if (saveTimer !== undefined) window.clearTimeout(saveTimer)
          // 保存失败/挂起不得阻塞关闭（2026-10-28：await 抛错时 Tauri 视为未放行，
          // 关闭按钮点了没反应）。兜底 1.5s 超时 + 吞错，最多丢 400ms 内的会话变更。
          try {
            await Promise.race([
              saveSession(tabs.tabs, tabs.activeId),
              new Promise((resolve) => window.setTimeout(resolve, 1500)),
            ])
          } catch {
            // 会话保存失败不阻塞关闭
          }
        })
        .then((unlisten) => {
          window.addEventListener('beforeunload', () => unlisten())
        })
    })

    watch(() => settings.theme, applyTheme)
    watch(() => [settings.zoom, settings.ligatures, settings.motion, settings.accent], applyAppearance)

    watch(
      () => tabs.activeId,
      (to, from) => {
        if (to !== from) track({ type: 'tab-switch', from: from ?? 'home', to: to ?? 'home' })
        const di = indexOfId(to) - indexOfId(from)
        if (di !== 0) slideName.value = di > 0 ? 'slide-left' : 'slide-right'
      },
    )

    return () => (
      <>
        <div class="app-shell">
          <TitleBar onReopenLast={reopenLastClosed} onGoHome={() => tabs.goHome()} />
          <main class="app-main">
            <Transition name={slideName.value} mode="out-in">
              {!tabs.activeTab ? <HomeView key="home" /> : <ViewerHost key={tabs.activeTab.id} tab={tabs.activeTab} />}
            </Transition>
          </main>
        </div>
        {paletteMode.value && <Palette mode={paletteMode.value} onClose={closePalette} />}
      </>
    )
  },
})
