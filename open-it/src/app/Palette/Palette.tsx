/**
 * 命令面板（Ctrl+Shift+P）/ 快速切换（Ctrl+P）（PRD §3.7 v1.5）
 * 一个复用浮层两种模式：commands 全部命令统一入口；switch 在当前标签 + MRU 间跳转
 */
import { computed, defineComponent, ref, type PropType } from 'vue'
import { fuzzyScore } from './fuzzy'
import { openFilePath, openViaDialog } from '@/composables/useFileOpen'
import { useTabsStore } from '@/stores/tabs'
import { useHistoryStore } from '@/stores/history'
import { useSettingsStore } from '@/stores/settings'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { CODE_THEMES } from '@/viewers/text/tokenize/themeRegistry'
import './Palette.scss'

interface Item {
  id: string
  label: string
  hint?: string
  run: () => void
}

export default defineComponent({
  name: 'Palette',
  props: { mode: { type: String as PropType<'commands' | 'switch'>, required: true } },
  emits: { close: () => true },
  setup(props, { emit }) {
    const tabs = useTabsStore()
    const history = useHistoryStore()
    const settings = useSettingsStore()

    const query = ref('')
    const active = ref(0)
    const listEl = ref<HTMLElement | null>(null)

    function toggleFullscreen(): void {
      const win = getCurrentWindow()
      void win.isFullscreen().then((fs) => win.setFullscreen(!fs))
    }

    function dispatch(name: string): void {
      window.dispatchEvent(new CustomEvent(name))
    }

    const allItems = computed<Item[]>(() => {
      if (props.mode === 'switch') {
        const openPaths = new Set(tabs.tabs.map((t) => t.path))
        const items: Item[] = tabs.tabs.map((t) => ({
          id: `tab-${t.id}`,
          label: t.name,
          hint: '已打开',
          run: () => tabs.activate(t.id),
        }))
        for (const e of history.sorted) {
          if (openPaths.has(e.path) || e.missing) continue
          items.push({
            id: `h-${e.path}`,
            label: e.name,
            hint: e.path,
            run: () => void openFilePath(e.path),
          })
        }
        return items
      }
      const items: Item[] = [
        { id: 'open', label: '打开文件…', hint: 'Ctrl+O', run: () => void openViaDialog() },
        {
          id: 'close-tab',
          label: '关闭当前标签',
          hint: 'Ctrl+W',
          run: () => {
            if (tabs.activeId) tabs.closeTab(tabs.activeId)
          },
        },
        { id: 'settings', label: '打开设置', hint: 'Ctrl+,', run: () => dispatch('openit/toggle-settings') },
        { id: 'fullscreen', label: '切换全屏', hint: 'F11', run: toggleFullscreen },
        { id: 'zoom-in', label: '界面放大', hint: 'Ctrl+=', run: () => settings.setZoom(settings.zoom + 10) },
        { id: 'zoom-out', label: '界面缩小', hint: 'Ctrl+-', run: () => settings.setZoom(settings.zoom - 10) },
        { id: 'zoom-reset', label: '缩放重置 100%', hint: 'Ctrl+0', run: () => settings.setZoom(100) },
        { id: 'clear-history', label: '清空浏览历史', hint: '首页 · 固定项保留', run: () => void history.clear() },
        {
          id: 'restore-toggle',
          label: settings.restoreSession ? '关闭「启动恢复会话」' : '开启「启动恢复会话」',
          run: () => settings.setRestoreSession(!settings.restoreSession),
        },
      ]
      for (const t of [
        { id: 'system' as const, label: '主题：跟随系统' },
        { id: 'light' as const, label: '主题：浅色' },
        { id: 'dark' as const, label: '主题：深色' },
      ]) {
        items.push({ id: `theme-${t.id}`, label: t.label, run: () => settings.setTheme(t.id) })
      }
      for (const ct of CODE_THEMES) {
        items.push({
          id: `code-theme-${ct.id}`,
          label: `代码主题：${ct.name}`,
          hint: ct.type === 'dark' ? '深色槽' : '浅色槽',
          run: () => settings.setCodeTheme(ct.type, ct.id),
        })
      }
      return items
    })

    const filtered = computed<Item[]>(() => {
      const q = query.value.trim()
      if (!q) return allItems.value
      return allItems.value
        .map((it) => ({ it, score: fuzzyScore(q, `${it.label} ${it.hint ?? ''}`) }))
        .filter((x): x is { it: Item; score: number } => x.score !== null)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.it)
    })

    function move(delta: 1 | -1): void {
      const n = filtered.value.length
      if (n === 0) return
      active.value = (active.value + delta + n) % n
      listEl.value?.children[active.value]?.scrollIntoView({ block: 'nearest' })
    }

    function runActive(): void {
      const item = filtered.value[active.value]
      if (!item) return
      item.run()
      emit('close')
    }

    function onKeydown(e: KeyboardEvent): void {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        move(1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        move(-1)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        runActive()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        emit('close')
      }
    }

    function onMaskClick(e: MouseEvent): void {
      // @click.self 语义：仅遮罩自身点击才关闭
      if (e.target === e.currentTarget) emit('close')
    }

    return () => (
      <div class="palette-mask" onClick={onMaskClick}>
        <div class="palette-panel">
          <input
            v-model={query.value}
            class="palette-input"
            placeholder={props.mode === 'commands' ? '输入命令…' : '切换到…（当前标签与最近文件）'}
            onKeydown={onKeydown}
          />
          <div ref={listEl} class="palette-list">
            {filtered.value.map((item, i) => (
              <button
                key={item.id}
                class={{ 'palette-item': true, active: i === active.value }}
                onMouseenter={() => {
                  active.value = i
                }}
                onClick={runActive}
              >
                <span class="label">{item.label}</span>
                {item.hint && <span class="hint">{item.hint}</span>}
              </button>
            ))}
            {filtered.value.length === 0 && <p class="empty">无匹配项</p>}
          </div>
        </div>
      </div>
    )
  },
})
