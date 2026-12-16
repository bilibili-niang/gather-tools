/**
 * useModalHost - useModal 命令式弹窗的宿主收敛（2026-10-14 工程化优化 D1）
 *
 * 之前每个调用点都手写「let modal: { close?: () => void } | null = null +
 * content 内 onClose={() => modal?.close?.()} + actions 重复」的 null 闭环样板；
 * 本 composable 统一持有当前弹窗，content/actions 以渲染函数形式接收 close 回调。
 *
 * 用法：
 *   const host = useModalHost()
 *   host.open({
 *     title: '标题', width: 760,
 *     content: (close) => <SomeModal onClose={close} />,
 *     actions: (close) => <Button onClick={close}>关闭</Button>,
 *   })
 *
 * 同一 host 重复 open 会先关掉上一个（防叠加）；组件卸载不需要 teardown
 * （useModal 自身的弹窗挂在 body，宿主页面卸载时弹窗仍在——与直接用 useModal 一致）。
 */
import { useModal } from '@pkg/core'
import type { VNode } from 'vue'

interface ModalHostOptions {
  title?: string
  width?: number | string
  rootClassName?: string
  footer?: VNode | null
  /** 渲染函数；参数 close 关闭当前弹窗 */
  content: (close: () => void) => any
  /** 可选底部操作区渲染函数 */
  actions?: (close: () => void) => any
  [key: string]: any
}

export function useModalHost() {
  let current: { close?: () => void } | null = null

  const close = () => current?.close?.()

  const open = (options: ModalHostOptions) => {
    if (current) close()
    const { content, actions, ...rest } = options
    current = useModal({
      ...rest,
      content: () => content(close),
      ...(actions ? { actions: () => actions(close) } : {})
    })
    return close
  }

  return { open, close }
}
