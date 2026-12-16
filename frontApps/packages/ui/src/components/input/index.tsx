import './index.scss'
import { defineComponent } from "vue"
import { Input as AntInput, type InputProps } from "ant-design-vue"

export default defineComponent({
  name: 'Input',
  props: {
    modelValue: { type: [String, Number], default: '' },
    placeholder: { type: String, default: undefined },
    label: { type: String, default: undefined },
    disabled: { type: Boolean, default: false },
    allowClear: { type: Boolean, default: false },
    // React antd 习惯：<Input type="textarea"> 渲染多行输入框；
    // ant-design-vue 不支持该写法，这里在包装层兼容
    type: { type: String, default: undefined },
  },
  emits: ['update:modelValue'],
  setup(props, { emit, attrs }) {
    const onUpdate = (val: string) => emit('update:modelValue', val)
    return () => {
      // commonProps 必须在渲染函数内构建:value 读 setup 主体是非响应式的,
      // 挂载后再更新的 modelValue(如路由 query 预填)永远不会同步到输入框
      const commonProps = {
        value: props.modelValue as any,
        'onUpdate:value': onUpdate,
        placeholder: props.placeholder ?? props.label,
        disabled: props.disabled,
        allowClear: props.allowClear,
        // type 是声明 prop（不进 attrs）：密码框等场景必须显式传给 AntInput，
        // 否则 <Input type="password"> 的 type 被静默丢弃、原生 input 退化为明文 text
        type: (props.type && props.type !== 'textarea' ? props.type : undefined) as InputProps['type'],
      }
      if (props.type === 'textarea') {
        // type/rows 等 textarea 专属属性随 attrs 透传，不能整体展开到 AntInput
        const { type: _type, ...restAttrs } = attrs as Record<string, any>
        return <AntInput.TextArea {...commonProps} rows={4} {...restAttrs} />
      }
      return <AntInput {...commonProps} {...attrs} />
    }
  },
})
