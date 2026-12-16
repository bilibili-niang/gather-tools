/**
 * 全局快捷键（OpenIt快捷键清单.md §1/§2；单源注册，TabBar 不再自带监听）
 *
 * Ctrl+Shift+P 命令面板 / Ctrl+P 快速切换（PRD §3.7）。
 * MVP 键位（本轮落地）：Ctrl+O / Ctrl+W / Ctrl+Shift+T / Ctrl+Tab(+Shift) /
 * Ctrl+1~9 / Ctrl+F / Ctrl+, / F11 / Ctrl+S（吞）/ Esc
 * 缩放三键 Ctrl+= / Ctrl+- / Ctrl+0 同写 settings.zoom（滑块联动）。
 * 未落：Ctrl+N 新窗口。
 */

import { getCurrentWindow } from '@tauri-apps/api/window'
import { openViaDialog } from './useFileOpen'
import { useTabsStore } from '@/stores/tabs'
import { useSettingsStore } from '@/stores/settings'

/** 就近浮层关闭链：设置 → 搜索 → （组件自定义监听 openit/esc） */
function handleEsc(): void {
  window.dispatchEvent(new CustomEvent('openit/esc'))
}

function showToastOnce(): void {
  if (document.getElementById('oi-readonly-toast')) return
  const el = document.createElement('div')
  el.id = 'oi-readonly-toast'
  el.textContent = 'Open It 是只读查看器，无需保存'
  el.style.cssText =
    'position:fixed;top:44px;left:50%;transform:translateX(-50%);z-index:9999;' +
    'background:var(--oi-warning, #b45309);color:#fff;padding:6px 14px;border-radius:6px;' +
    'font-size:13px;box-shadow:0 2px 8px rgba(0,0,0,.3)'
  document.body.append(el)
  window.setTimeout(() => el.remove(), 2400)
}

export function handleShortcut(e: KeyboardEvent): void {
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()
  const tabs = useTabsStore()
  const settings = useSettingsStore()

  // IME 组合输入中不抢键（快捷键清单 §2②）
  if (e.isComposing) return

  if (mod) {
    switch (key) {
      case 'o':
        e.preventDefault()
        void openViaDialog()
        return
      case 'w':
        e.preventDefault()
        if (tabs.activeId) tabs.closeTab(tabs.activeId)
        return
      case 't':
        if (e.shiftKey) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('openit/reopen-last'))
          return
        }
        return
      case 'f':
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('openit/focus-search'))
        return
      case 'p':
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('openit/palette', { detail: e.shiftKey ? 'commands' : 'switch' }))
        return
      case ',':
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('openit/toggle-settings'))
        return
      case '=':
      case '+':
        e.preventDefault()
        settings.setZoom(settings.zoom + 10)
        return
      case '-':
        e.preventDefault()
        settings.setZoom(settings.zoom - 10)
        return
      case '0':
        e.preventDefault()
        settings.setZoom(100)
        return
      case 's':
        // 裁决③：吞掉 + 一次性轻提示（完全沉默=以为没生效，模态=违反黄条哲学）
        e.preventDefault()
        showToastOnce()
        return
      case 'tab': {
        e.preventDefault()
        tabs.activateAdjacent(e.shiftKey ? -1 : 1)
        return
      }
      default:
        if (/^[1-9]$/.test(e.key)) {
          e.preventDefault()
          tabs.activateByIndex(Number(e.key) - 1)
          return
        }
        return
    }
  }

  if (e.key === 'F11') {
    e.preventDefault()
    const win = getCurrentWindow()
    void win.isFullscreen().then((fs) => win.setFullscreen(!fs))
    return
  }
  if (e.key === 'Escape') {
    handleEsc()
    return
  }

  // 媒体查看器键位（空格播放暂停 / ←→ 快退快进 5s / ↑↓ 音量 / M 静音）：
  // 仅活动标签是 media 时分发；焦点在输入控件/按钮上不抢键（搜索框打空格是打字不是播放）
  if (tabs.activeTab?.kind === 'media') {
    const target = e.target as HTMLElement | null
    const tag = target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || target?.isContentEditable) return
    const mediaKeys: Record<string, string> = {
      ' ': 'space',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ArrowUp: 'up',
      ArrowDown: 'down',
      m: 'm',
      M: 'm',
    }
    const mapped = mediaKeys[e.key]
    if (mapped) {
      e.preventDefault()
      window.dispatchEvent(new CustomEvent('openit/media-key', { detail: mapped }))
    }
  }
}

let installed = false

export function installShortcuts(): void {
  if (installed) return
  installed = true
  window.addEventListener('keydown', handleShortcut)
}
