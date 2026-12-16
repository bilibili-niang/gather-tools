import { computed, defineComponent, ref } from 'vue'
import { useHistoryStore } from '@/stores/history'
import { openFilePath, openViaDialog } from '@/composables/useFileOpen'
import { formatFileSize, formatLastOpened, dirNameOf } from '@/utils/format'
import type { TypeFamily } from '@/viewers/registry'
import FileIcon from '@/app/FileIcon/FileIcon'
import './HomeView.scss'

const FAMILIES: { value: TypeFamily | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'code', label: '代码/文本' },
  { value: 'doc', label: '文档' },
  { value: 'sheet', label: '表格' },
  { value: 'image', label: '图片' },
  { value: 'media', label: '媒体' },
  { value: 'other', label: '其他' },
]

export default defineComponent({
  name: 'HomeView',
  setup() {
    const history = useHistoryStore()

    const keyword = ref('')
    const family = ref<TypeFamily | 'all'>('all')

    const list = computed(() => history.filter(family.value, keyword.value))

    function open(path: string): void {
      void openFilePath(path)
    }

    function reveal(path: string): void {
      void import('@tauri-apps/plugin-opener').then((m) => m.revealItemInDir(path))
    }

    return () => (
      <div class="home">
        <section class="hero">
          <h1 class="hero-title">把任何文件扔进来</h1>
          <p class="hero-sub">3 秒查看器 · 双击即开 · 大文件不卡 · 只读不动你的文件</p>
          <button class="pick-btn" onClick={() => openViaDialog()}>
            选择文件打开
          </button>
        </section>

        {history.entries.length > 0 && (
          <section class="mru">
            <header class="mru-head">
              <h2 class="mru-title">最近打开</h2>
              <div class="mru-tools">
                <div class="family-tabs">
                  {FAMILIES.map((f) => (
                    <button
                      key={f.value}
                      class={{ 'family-tab': true, active: family.value === f.value }}
                      onClick={() => {
                        family.value = f.value
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                <input v-model={keyword.value} class="search" type="text" placeholder="搜索历史…" />
                <button class="ghost-btn danger" title="清空历史" onClick={() => void history.clear()}>
                  清空
                </button>
              </div>
            </header>

            <ul class="mru-list">
              {list.value.map((entry) => (
                <li
                  key={entry.path}
                  class={{ 'mru-item': true, missing: entry.missing }}
                  onClick={() => open(entry.path)}
                >
                  <div class="item-main">
                    <span class="item-name">
                      <FileIcon file={entry.name} />
                      {entry.pinned && (
                        <svg class="pin-mark" viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M16,12V4H17V2H7V4H8V12L6,14V16H11V22H13V16H18V14L16,12Z" />
                        </svg>
                      )}
                      {entry.name}
                    </span>
                    <span class="item-dir">{dirNameOf(entry.path)}</span>
                  </div>
                  <div class="item-side">
                    <div class="item-meta">
                      <span>{formatFileSize(entry.size)}</span>
                      <span>{formatLastOpened(entry.lastOpenedAt)}</span>
                      <span>{entry.openCount} 次</span>
                    </div>
                    <div class="item-actions">
                      <button
                        class="ghost-btn"
                        title="固定"
                        onClick={(e) => {
                          e.stopPropagation()
                          void history.togglePin(entry.path)
                        }}
                      >
                        {entry.pinned ? '已固定' : '固定'}
                      </button>
                      <button
                        class="ghost-btn"
                        title="在文件夹中显示"
                        onClick={(e) => {
                          e.stopPropagation()
                          reveal(entry.path)
                        }}
                      >
                        所在目录
                      </button>
                      <button
                        class="ghost-btn danger"
                        title="从历史移除"
                        onClick={(e) => {
                          e.stopPropagation()
                          void history.remove(entry.path)
                        }}
                      >
                        移除
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {list.value.length === 0 && <p class="mru-empty">没有匹配的历史记录</p>}
          </section>
        )}
      </div>
    )
  },
})
