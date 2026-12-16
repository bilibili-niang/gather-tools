import { defineComponent } from 'vue'
import { Tabs as AntTabs, TabPane as AntTabPane } from 'ant-design-vue'
import './style.scss'

const UiTabs = defineComponent({
  name: 'Tabs',
  props: {
    popupClassName: { type: String, default: '' }
  },
  setup(props, { attrs, slots }) {
    const className = attrs?.class as any
    const popupClass = [props.popupClassName, 'ui-liquid-glass-popup'].filter(Boolean).join(' ')

    return () => (
      <AntTabs
        class={[className, 'ui-liquid-glass-surface']}
        popupClassName={popupClass}
        {...attrs}
        v-slots={slots}
      />
    )
  }
})

export default UiTabs

// antd Tabs 原生携带静态子组件（Tabs.TabPane），封装组件默认不继承——
// 不补挂会让 `Tabs.TabPane` 成员访问得到 undefined（createVNode(undefined) →
// "Invalid vnode type" 警告 + tablist 渲染空白；受害者：jsf array/list widget）
;(UiTabs as any).TabPane = AntTabPane
export const TabPane = AntTabPane
