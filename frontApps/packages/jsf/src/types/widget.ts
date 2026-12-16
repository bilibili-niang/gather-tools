import type { ComponentPublicInstance, ExtractPropTypes, FunctionalComponent } from 'vue'
import { CommonPropsDefine, type ComponentPublicInstanceConstructor } from './common'

export type WidgetComponentType = ComponentPublicInstance<ExtractPropTypes<typeof CommonWidgetPropsDefine>>

// 注册表只负责动态渲染，不约束具体 props/emits：兼容 defineComponent 产物与函数式组件
/* eslint-disable @typescript-eslint/no-explicit-any */
export type WidgetComponentDefine =
  | ComponentPublicInstanceConstructor<WidgetComponentType>
  | (new (...args: any[]) => any)
  | FunctionalComponent<any>
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface WidgetConfig {
  [key: string]: any
}

/** attrs */
export const NoPropsDefine = {
  title: {},
  class: {},
  style: {},
  pure: {}
}

export const CommonWidgetPropsDefine = {
  ...NoPropsDefine,
  ...CommonPropsDefine
} as const

/** 已注册控件 */
export type RegisteredWidgets = {
  [k: string]: WidgetComponentDefine
} & {
  NotFoundWidget?: WidgetComponentDefine
}
