/**
 * @pkg/ui 最小类型声明（typecheck shim）。
 *
 * 背景：@pkg/ui 以源码态发布（main=src/lib.ts），vue-tsc 会深查其全部源码，
 * 而该共享包存在与本应用无关的类型错误（宿主 admin 同样存在，属宿主包自身问题）。
 * 本 shim 让 CodeScope 的类型检查与宿主共享包解耦——vite 构建不受影响（仍用真包）。
 *
 * 维护规则：用到新组件时在此补声明（宽松到"能表达用法"即可）；
 * 宿主 ui 包类型产物化后可整体删除本文件。
 */
import type { DefineComponent } from 'vue'

type CsComponent = DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>

declare module '@pkg/ui' {
  export const ConfigProvider: DefineComponent<
    { prefixCls?: string; theme?: Record<string, unknown>; renderEmpty?: () => unknown },
    Record<string, unknown>,
    unknown
  >
  export const Button: CsComponent
  export const Empty: CsComponent
  export const Input: CsComponent
  export const Select: CsComponent
  export const Spin: CsComponent
  export const Pagination: CsComponent
  export const Tag: CsComponent
  export const Tooltip: CsComponent
  export const Popconfirm: CsComponent
  export const Modal: CsComponent
  export const Table: CsComponent
  export const Segmented: CsComponent
  export const ResourceCard: CsComponent
  export const PosterCard: CsComponent
  export const Icon: CsComponent
}
