import './welcome.scss'
import { defineComponent, ref } from 'vue'
import { useProjectStore } from '../stores/project'

/**
 * P1 欢迎页（F2 §4.1）：品牌区 + 主操作（打开目录）+ 隐私行。
 */
export default defineComponent({
  name: 'Welcome',
  setup() {
    const store = useProjectStore()
    const opening = ref(false)

    async function openDirectory(): Promise<void> {
      const bridge = window.codeScope
      if (!bridge || opening.value) return
      opening.value = true
      try {
        const res = await bridge.project.selectDirectory()
        if (res.opened && res.path) await store.openProject(res.path)
      } finally {
        opening.value = false
      }
    }

    return () => (
      <main class="welcome">
        <section class="welcome__brand">
          <h1>CodeScope</h1>
          <p class="welcome__tagline">看清 JS/TS 项目的死代码与依赖关系</p>
        </section>

        <section class="welcome__actions">
          <button class="welcome__primary" disabled={opening.value} onClick={openDirectory}>
            {opening.value ? '选择目录…' : '打开项目目录'}
          </button>
        </section>

        <footer class="welcome__privacy">
          <span>纯本地运行，代码不出本机</span>
        </footer>
      </main>
    )
  },
})
