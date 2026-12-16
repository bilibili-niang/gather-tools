import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App'
import './design/base.scss'

import { useSettingsStore, configureSettingsPersistence } from './stores/settings'
import { useHistoryStore } from './stores/history'
import { getSetting, setSetting } from './services/bridge'
import { installShortcuts } from './composables/useShortcuts'

configureSettingsPersistence({ get: getSetting, set: setSetting })

const app = createApp(App)
app.use(createPinia())

// 启动即恢复本地状态（设置先载，主题立即可用；历史从 rusqlite 拉取）
const settings = useSettingsStore()
await settings.load()
const history = useHistoryStore()
void history.load()

installShortcuts()
app.mount('#app')
