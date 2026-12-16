import './index.scss'
import { defineComponent } from 'vue'
import { Menu as AntMenu } from 'ant-design-vue'

/**
 * Menu 二次封装（thin wrapper + 显式契约，先例同 pagination）：
 * - antd cssinjs 的 colorPrimary 不随 --ice-color-primary 主题选择器联动，且
 *   antd 选中底色走固定浅色阶（暗色下刺眼），主题统一在 index.scss 以变量覆盖；
 * - 缺显式契约时 lib.ts 的 export * 兜底等于裸透传 antd Menu，这里把侧边导航
 *   常用的受控三件套（items/selectedKeys/openKeys）与事件显式化，事件以
 *   select(key) / openChange(keys) 形式回抛；
 * - 未传 items 时退回 children 插槽自绘（attrs 透传保持兼容）。
 */
export default defineComponent({
  name: 'UiMenu',
  props: {
    /** 菜单数据（antd items 形状：{ key, label, icon?, children? }） */
    items: { type: Array as () => any[], default: undefined },
    /** 受控选中 key（业务侧绑路由路径） */
    selectedKeys: { type: Array as () => string[], default: () => [] },
    /** 受控展开分组 key */
    openKeys: { type: Array as () => string[], default: () => [] },
    mode: { type: String as () => 'inline' | 'vertical', default: 'inline' },
    popupClassName: { type: String, default: '' }
  },
  emits: {
    /** 点击叶子项：回抛 key */
    select: (_key: string) => true,
    /** 分组展开收起：回抛全部展开 key */
    openChange: (_openKeys: string[]) => true
  },
  setup(props, { attrs, slots, emit }) {
    const className = attrs?.class as any
    const popupClass = [props.popupClassName, 'ui-liquid-glass-popup'].filter(Boolean).join(' ')

    return () => (
      <AntMenu
        class={[className, 'ui-liquid-glass-surface']}
        popupClassName={popupClass}
        items={props.items as any}
        mode={props.mode}
        selectedKeys={props.selectedKeys as any}
        openKeys={props.openKeys as any}
        onClick={(info: any) => emit('select', String(info?.key))}
        onOpenChange={(keys: any) => emit('openChange', (keys || []).map(String))}
        {...attrs}
        v-slots={slots}
      />
    )
  }
})
