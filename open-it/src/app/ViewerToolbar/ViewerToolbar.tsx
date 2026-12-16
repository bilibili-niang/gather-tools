/**
 * 查看器操作栏（可复用容器）：viewer 把动作注册进来，壳层统一渲染
 * 动作 = { id, label, title?, active?, onClick }；后续编码切换/换行/导出等动作都挂这里
 */
import { defineComponent, type PropType } from 'vue'
import './ViewerToolbar.scss'

export interface ViewerAction {
  id: string
  label: string
  title?: string
  active?: boolean
  onClick: () => void
}

export default defineComponent({
  name: 'ViewerToolbar',
  props: {
    actions: { type: Array as PropType<ViewerAction[]>, required: true },
  },
  setup(props) {
    return () => (
      <div class="viewer-toolbar">
        {props.actions.map((a) => (
          <button
            key={a.id}
            class={{ 'vt-btn': true, active: a.active === true }}
            title={a.title ?? a.label}
            onClick={a.onClick}
          >
            {a.label}
          </button>
        ))}
      </div>
    )
  },
})
