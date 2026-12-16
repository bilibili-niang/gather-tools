/**
 * viewState 持久化 store（F5 §7：activeView/listMode 恢复；windowState 归主进程管）。
 * 变更即时写 config project-state（scope='project-state'，projectPath='' 全局态）。
 */
import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export const useViewStateStore = defineStore('viewState', () => {
  const activeView = ref<'graph' | 'list'>('list')
  const loaded = ref(false)

  async function load(): Promise<void> {
    const bridge = window.codeScope
    if (!bridge) return
    try {
      const res = await bridge.config.get({ scope: 'project-state' })
      const view = res.values.viewState as { activeView?: 'graph' | 'list' } | undefined
      if (view?.activeView === 'graph' || view?.activeView === 'list') {
        activeView.value = view.activeView
      }
    } catch {
      // 损坏自愈：回落默认（E1 §8）
    }
    loaded.value = true
  }

  watch(activeView, (val) => {
    if (!loaded.value) return
    void window.codeScope?.config
      .set({ scope: 'project-state', patch: { viewState: { activeView: val } } })
      .catch(() => undefined)
  })

  return { activeView, loaded, load }
})
