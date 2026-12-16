import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App'
import { useProjectStore } from './stores/project'
import { initThemeFromSettings } from './theme'
// 全局令牌与 ice- 前缀基础样式（admin 同款接入姿势，技术调查 §3.2）
import '@pkg/styles'
// 渲染层公共类（ws-btn/ws-seg 等，原各 .vue scoped 重复定义收口）
import './styles/shared.scss'

const pinia = createPinia()
const app = createApp(App)
app.use(pinia)
// E2：mount 前恢复主题（本地 IPC 毫秒级，避免首帧错色）
void initThemeFromSettings().finally(() => app.mount('#app'))

// E2E 冒烟钩子：?e2eProject=<路径> 自动打开项目（配合 CODESCOPE_E2E_PROJECT 注入）
const e2eProject = new URLSearchParams(location.search).get('e2eProject')
if (e2eProject) {
  const store = useProjectStore(pinia)
  void store.openProject(e2eProject)
}
