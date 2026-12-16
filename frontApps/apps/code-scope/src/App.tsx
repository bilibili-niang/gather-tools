import { defineComponent } from 'vue'
import { storeToRefs } from 'pinia'
import { ConfigProvider } from '@pkg/ui'
import Welcome from './views/Welcome'
import Workspace from './views/Workspace'
import { useProjectStore } from './stores/project'
import { useViewStateStore } from './stores/viewState'

/**
 * 应用壳：ice- 前缀注入 + 无项目/工作台切换（P1/P2）。
 * 全局令牌与基础样式在 main.ts 引入；主题属性由 theme.ts 写 html[theme]。
 */
export default defineComponent({
  name: 'App',
  setup() {
    const store = useProjectStore()
    const { hasProject } = storeToRefs(store)
    // F5 viewState：启动加载持久化的视图状态（activeView 跨会话恢复）
    void useViewStateStore().load()
    return () => (
      <ConfigProvider prefixCls="ice-">{hasProject.value ? <Workspace /> : <Welcome />}</ConfigProvider>
    )
  },
})
