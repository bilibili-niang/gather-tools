import './index.scss'
import { defineComponent } from 'vue'
import { Checkbox as AntCheckbox } from 'ant-design-vue'

/**
 * @pkg/ui Checkbox 二次封装（2026-12-04）
 *
 * 背景：此前 lib.ts 只有 `export * from 'ant-design-vue'` 裸透传 Checkbox，
 * 业务侧拿到的其实是未套主题的原版 Antd 勾选框（视觉上就是原生方块）。
 * 这里对齐 Radio 封装的口径：统一 liquid-glass surface + 主题变量覆盖。
 */
const Checkbox = defineComponent({
  name: 'UiCheckbox',
  props: {
    effect: {
      type: String as () => 'default' | 'liquid-glass' | undefined,
      default: 'liquid-glass'
    }
  },
  setup(props, { attrs, slots }) {
    const className = attrs?.class as any
    const effectClass = props.effect === 'liquid-glass' ? 'ui-liquid-glass-surface' : null
    // 双类抬高特异性，压过 antd cssinjs 注入的同名选中态规则（AGENTS §17.15）
    return () => (
      <AntCheckbox
        {...attrs}
        class={[className, effectClass, 'ui-checkbox-themed']}
        v-slots={slots}
      />
    )
  }
})

// 透传 Group，保持 <Checkbox.Group> 与 Antd 原生 API 一致
;(Checkbox as any).Group = AntCheckbox.Group

export default Checkbox
