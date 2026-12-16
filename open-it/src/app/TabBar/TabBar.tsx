import { defineComponent, onBeforeUnmount } from 'vue'
import { useTabsStore } from '@/stores/tabs'
import FileIcon from '../FileIcon/FileIcon'
import './TabBar.scss'

export default defineComponent({
  name: 'TabBar',
  emits: { reopenLast: () => true },
  setup(_props, { emit }) {
    const tabs = useTabsStore()

    function close(event: MouseEvent, id: string): void {
      event.stopPropagation()
      tabs.closeTab(id)
    }

    // Ctrl+Shift+T 重开（产品需求 §3.5）由 useShortcuts 统一注册，这里只听事件
    function onReopenLast(): void {
      emit('reopenLast')
    }
    window.addEventListener('openit/reopen-last', onReopenLast)
    onBeforeUnmount(() => window.removeEventListener('openit/reopen-last', onReopenLast))

    return () => (
      <div class="tabbar tabbar-inner" data-tauri-drag-region>
        {tabs.tabs.map((tab, index) => (
          <div
            key={tab.id}
            class={{ tab: true, active: tab.id === tabs.activeId, errored: tab.error !== null }}
            onClick={() => tabs.activate(tab.id)}
            onDragover={(e: Event) => e.preventDefault()}
            onDrop={(e: Event) => {
              e.preventDefault()
              tabs.reorder(index, index)
            }}
          >
            <FileIcon kind={tab.kind} />
            <span class="tab-name">{tab.name}</span>
            <button class="tab-close" title="关闭 (Ctrl+W)" onClick={(e) => close(e, tab.id)}>
              ×
            </button>
          </div>
        ))}
        {tabs.canReopen && <span class="reopen-hint">Ctrl+Shift+T 重开</span>}
      </div>
    )
  },
})
