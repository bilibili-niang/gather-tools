import { defineComponent, onBeforeUnmount, ref } from 'vue'
import { getCurrentWindow } from '@tauri-apps/api/window'
import TabBar from '../TabBar/TabBar'
import SettingsDialog from '../SettingsDialog/SettingsDialog'
import './TitleBar.scss'

export default defineComponent({
  name: 'TitleBar',
  emits: { reopenLast: () => true, goHome: () => true },
  setup(_props, { emit }) {
    const win = getCurrentWindow()
    const showSettings = ref(false)

    // 自定义窗口拖动（data-tauri-drag-region 在本机失效的兜底）：header 全区
    // mousedown → startDragging 原生拖动循环。排除整条 tabbar（含标签间空隙）：
    // 原生拖动会把按下滑动的手势判定为拖拽意图，click 不再派发——
    // 任何可能承载点击的区域（按钮/标签/标签条）都不得进入拖动。
    // 设置浮层挂在 header 内部（全局遮罩），整棵子树排除——否则下拉/滑杆/取色器
    // 的 mousedown 全被原生拖动捕获，控件完全不可交互（2026-10-27 实测事故）
    function onDragStart(e: MouseEvent): void {
      if (e.button !== 0) return
      if ((e.target as HTMLElement).closest('button, .tabbar, .settings-mask')) return
      void win.startDragging()
    }

    function onEsc(): void {
      showSettings.value = false
    }
    window.addEventListener('openit/toggle-settings', () => {
      showSettings.value = !showSettings.value
    })
    window.addEventListener('openit/esc', onEsc)
    onBeforeUnmount(() => {
      window.removeEventListener('openit/esc', onEsc)
    })

    function minimize(): void {
      void win.minimize()
    }
    function toggleMaximize(): void {
      void win.toggleMaximize()
    }
    function close(): void {
      void win.close()
    }

    function onBrandClick(e: MouseEvent): void {
      e.stopPropagation()
      emit('goHome')
    }

    function onBrandMousedown(e: MouseEvent): void {
      e.stopPropagation()
    }

    return () => (
      <header class="titlebar" data-tauri-drag-region onMousedown={onDragStart}>
        <div
          class="brand"
          data-tauri-drag-region
          title="回到首页"
          onMousedown={onBrandMousedown}
          onClick={onBrandClick}
        >
          Open It
        </div>
        <TabBar class="tabbar" onReopenLast={() => emit('reopenLast')} />
        <div class="actions">
          <button
            class="action-btn"
            title="设置"
            onClick={() => {
              showSettings.value = true
            }}
          >
            ⚙
          </button>
          <div class="win-controls" data-tauri-drag-region>
            <button class="win-btn" title="最小化" onClick={minimize}>
              ─
            </button>
            <button class="win-btn" title="最大化" onClick={toggleMaximize}>
              □
            </button>
            <button class="win-btn win-close" title="关闭" onClick={close}>
              ×
            </button>
          </div>
        </div>
        {showSettings.value && <SettingsDialog onClose={() => (showSettings.value = false)} />}
      </header>
    )
  },
})
