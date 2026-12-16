import { Modal as AntModal, type ModalProps } from '@pkg/ui'
import useAppStore from '../../stores/app'

/**
 * useModal 入参
 * - content: 弹层主体内容（VNode / 组件 / 渲染函数）
 * - loading: 初始 loading（会映射到 confirmLoading）
 * - actions: 底部操作区（会映射到底层 footer）
 * - fullScreen: 是否以全屏模式打开弹层
 * - fullScreenTop: 全屏模式下的顶部偏移（默认 8）
 * - 其余参数透传给 @pkg/ui Modal.open
 */
type UseModalOptions = { content: any; loading?: boolean; actions?: any; fullScreen?: boolean; fullScreenTop?: number; rootClassName?: string; persistent?: boolean } & ModalProps

/**
 * useModal 返回实例
 * - close/destroy: 关闭弹层
 * - update: 动态更新弹层配置
 * - setLoading: 便捷设置确认按钮 loading
 */
type UseModalInstance = {
  close?: () => void
  destroy?: () => void
  update?: (config: any) => void
  setLoading?: (loading: boolean) => void
}

/**
 * 打开一个受项目样式与 zIndex 体系管理的弹层
 */
const useModal = (options: UseModalOptions) => {
  const { zIndex = useAppStore().getGlobalModalZIndex(), ...restOptions } = options
  const modal = AntModal.open({
    zIndex,
    ...restOptions
  }) as UseModalInstance

  /**
   * 统一 loading 设置入口：映射到底层 confirmLoading
   */
  modal.setLoading = (loading: boolean) => {
    modal.update?.({ confirmLoading: loading })
  }

  return modal
}

export default useModal
