import { defineComponent, ref, onMounted, onUnmounted, computed } from 'vue'
import { getLogs, subscribeLogs, clearLogs, formatLogsForExport, generateExportFileName, type LogEntry } from '../../logger'
import './style.scss'

export default defineComponent({
  name: 'DebugPanel',
  setup() {
    const logs = ref<LogEntry[]>([])
    const showMenu = ref(false)
    const showLogViewer = ref(false)
    const unsubscribe = ref<(() => void) | null>(null)
    const copySuccess = ref(false)
    const exportSuccess = ref(false)

    const logStats = computed(() => {
      const stats = { log: 0, info: 0, warn: 0, error: 0, debug: 0 }
      logs.value.forEach((log) => {
        stats[log.type]++
      })
      return stats
    })

    const hasErrors = computed(() => logStats.value.error > 0)

    onMounted(() => {
      unsubscribe.value = subscribeLogs((newLogs) => {
        logs.value = newLogs
      })
    })

    onUnmounted(() => {
      if (unsubscribe.value) {
        unsubscribe.value()
      }
    })

    const handleViewLogs = () => {
      showLogViewer.value = true
      showMenu.value = false
    }

    const handleCopyLogs = async () => {
      const content = formatLogsForExport(logs.value)
      try {
        await navigator.clipboard.writeText(content)
        copySuccess.value = true
        setTimeout(() => {
          copySuccess.value = false
        }, 2000)
      } catch (err) {
        console.error('复制失败:', err)
      }
      showMenu.value = false
    }

    const handleExportLogs = async () => {
      try {
        const content = formatLogsForExport(logs.value)
        const fileName = generateExportFileName()

        const showSaveFilePicker = (window as unknown as { showSaveFilePicker?: (options: unknown) => Promise<unknown> }).showSaveFilePicker
        if (showSaveFilePicker) {
          const handle = await showSaveFilePicker({
            suggestedName: fileName,
            types: [
              {
                description: '日志文件',
                accept: { 'text/plain': ['.txt'] },
              },
            ],
          }) as { createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }> }
          const writable = await handle.createWritable()
          await writable.write(new Blob([content], { type: 'text/plain' }))
          await writable.close()
        } else {
          const blob = new Blob([content], { type: 'text/plain' })
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = fileName
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          URL.revokeObjectURL(url)
        }

        exportSuccess.value = true
        setTimeout(() => {
          exportSuccess.value = false
        }, 2000)
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          console.error('导出失败:', err)
        }
      }
      showMenu.value = false
    }

    const handleClearLogs = () => {
      clearLogs()
      showMenu.value = false
    }

    const formatTime = (timestamp: number) => {
      return new Date(timestamp).toLocaleTimeString()
    }

    const getLogClass = (type: LogEntry['type']) => {
      return `log-item log-${type}`
    }

    return () => (
      <>
        <div
          class="debug-panel"
          onMouseenter={() => (showMenu.value = true)}
          onMouseleave={() => (showMenu.value = false)}
        >
          <div class={`debug-button ${hasErrors.value ? 'has-error' : ''}`}>
            <span class="debug-icon">🐛</span>
            {logs.value.length > 0 && <span class="debug-badge">{logs.value.length}</span>}
          </div>

          {showMenu.value && (
            <div class="debug-menu">
              <div class="debug-menu-header">
                <span>调试工具</span>
                <span class="debug-stats">
                  {logStats.value.error > 0 && <span class="stat-error">{logStats.value.error} 错误</span>}
                </span>
              </div>
              <div class="debug-menu-item" onClick={handleViewLogs}>
                <span class="menu-icon">👁️</span>
                <span>查看日志</span>
                <span class="menu-count">{logs.value.length}</span>
              </div>
              <div class="debug-menu-item" onClick={handleCopyLogs}>
                <span class="menu-icon">📋</span>
                <span>复制日志</span>
                {copySuccess.value && <span class="menu-success">✓</span>}
              </div>
              <div class="debug-menu-item" onClick={handleExportLogs}>
                <span class="menu-icon">💾</span>
                <span>导出日志</span>
                {exportSuccess.value && <span class="menu-success">✓</span>}
              </div>
              <div class="debug-menu-divider"></div>
              <div class="debug-menu-item debug-menu-item-danger" onClick={handleClearLogs}>
                <span class="menu-icon">🗑️</span>
                <span>清空日志</span>
              </div>
            </div>
          )}
        </div>

        {showLogViewer.value && (
          <div class="log-viewer-overlay" onClick={() => (showLogViewer.value = false)}>
            <div class="log-viewer" onClick={(e) => e.stopPropagation()}>
              <div class="log-viewer-header">
                <h3>日志查看器</h3>
                <div class="log-viewer-actions">
                  <span class="log-count">共 {logs.value.length} 条日志</span>
                  <button class="viewer-btn" onClick={handleCopyLogs}>
                    复制
                  </button>
                  <button class="viewer-btn" onClick={handleExportLogs}>
                    导出
                  </button>
                  <button class="viewer-btn viewer-btn-close" onClick={() => (showLogViewer.value = false)}>
                    ✕
                  </button>
                </div>
              </div>
              <div class="log-viewer-filters">
                <span class="filter-label">筛选:</span>
                {(['log', 'info', 'warn', 'error', 'debug'] as const).map((type) => (
                  <span key={type} class={`filter-tag filter-${type}`}>
                    {type.toUpperCase()}: {logStats.value[type]}
                  </span>
                ))}
              </div>
              <div class="log-viewer-content">
                {logs.value.length === 0 ? (
                  <div class="log-empty">暂无日志</div>
                ) : (
                  logs.value.map((log) => (
                    <div key={log.id} class={getLogClass(log.type)}>
                      <span class="log-time">{formatTime(log.timestamp)}</span>
                      <span class={`log-type log-type-${log.type}`}>{log.type.toUpperCase()}</span>
                      <span class="log-message">{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </>
    )
  },
})
