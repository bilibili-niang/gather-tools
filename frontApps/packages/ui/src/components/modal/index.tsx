import { ConfigProvider, Modal, type ModalFuncProps, type ModalProps } from 'ant-design-vue'
import './index.scss'
import { PREFIX_CLS } from '@pkg/config'
import { createVNode, render as vueRender } from 'vue'
import { CloseOutlined } from '@ant-design/icons-vue'
import { renderAnyNode } from '@pkg/utils'

type UiModalFuncProps = ModalFuncProps & {
  actions?: any
  loading?: boolean
  confirmLoading?: boolean
  fullScreen?: boolean
  fullscreen?: boolean
  rootClassName?: string
  wrapClassName?: string
  top?: string | number
  onClose?: () => void
}

type ModalOpenProps = ModalProps & { content: any; actions?: any; loading?: boolean; fullScreen?: boolean; fullscreen?: boolean }

type ConfigUpdate = ModalOpenProps | ((prevConfig: ModalOpenProps) => ModalOpenProps)

Modal.$__zIndex__ = 1000

const getDefaults = (options: UiModalFuncProps) => {
  const footer = (options as any).footer ?? (options as any).actions ?? undefined
  const isFullScreen = Boolean((options as any).fullScreen || (options as any).fullscreen)
  const fullScreenClass = isFullScreen ? 'ui-modal-fullscreen' : ''
  return {
    ...options,
    footer,
    width: isFullScreen ? '100%' : options.width,
    top: isFullScreen ? 0 : options.top,
    centered: isFullScreen ? false : options.centered,
    style: options.style,
    rootClassName: options.rootClassName,
    wrapClassName: [options.wrapClassName, fullScreenClass].filter(Boolean).join(' '),
    closeIcon: options.closeIcon ?? <CloseOutlined />,
    cancelText: options.cancelText ?? '取消',
    okText: options.okText ?? '确定',
    confirmLoading: options.confirmLoading ?? (options as any).loading,
    prefixCls: options.prefixCls ?? PREFIX_CLS,
    zIndex: options.zIndex ?? (++Modal.$__zIndex__ || undefined)
  }
}

const nativeConfirm = Modal.confirm
;(Modal as any).confirm = (options: UiModalFuncProps) => {
  return nativeConfirm(getDefaults(options))
}

const nativeInfo = Modal.info
;(Modal as any).info = (options: UiModalFuncProps) => {
  return nativeInfo(getDefaults(options))
}

const nativeWarn = Modal.warn
;(Modal as any).warn = (options: UiModalFuncProps) => {
  return nativeWarn(getDefaults(options))
}

const nativeError = Modal.error
;(Modal as any).error = (options: UiModalFuncProps) => {
  return nativeError(getDefaults(options))
}

const nativeSuccess = Modal.success
;(Modal as any).success = (options: UiModalFuncProps) => {
  return nativeSuccess(getDefaults(options))
}

;(Modal as any).$__zIndex__ = (Modal as any).$__zIndex__ || 1000
;(Modal as any).$__open_count__ = (Modal as any).$__open_count__ || 0

Modal.open = (options: ModalOpenProps) => {
  const container = document.createElement('div')
  document.body.appendChild(container)

  // 锁定页面滚动（仅在第一个弹窗打开时锁定）
  const prevBodyOverflow = document.body.style.overflow
  if ((Modal as any).$__open_count__++ === 0) {
    document.body.style.overflow = 'hidden'
  }

  let currentConfig = getDefaults({
    ...options,
    footer: (options as any).footer ?? (options as any).actions ?? undefined,
    closeIcon: options.closeIcon ?? <CloseOutlined />,
    width: (((options as any).fullScreen || (options as any).fullscreen) ? '100%' : options.width) ?? 'auto',
    onClose: close,
    open: true
  }) as any

  let modalInstance: any = null
  let isClosing = false

  function destroy(...args: any[]) {
    if (modalInstance) {
      try {
        vueRender(null, container as any)
      } finally {
        modalInstance = null
        container.parentNode && container.parentNode.removeChild(container)
        // 恢复页面滚动（当最后一个弹窗关闭时）
        if (--(Modal as any).$__open_count__ === 0) {
          document.body.style.overflow = prevBodyOverflow
        }
      }
    }
  }

  function close(this: typeof close, ...args: any[]) {
    if (isClosing || !modalInstance) return
    isClosing = true
    currentConfig = {
      ...currentConfig,
      open: false,
      afterClose: () => {
        try {
          if (typeof options.afterClose === 'function') {
            options.afterClose()
          }
        } finally {
          destroy.apply(this, args)
          isClosing = false
        }
      }
    }
    update(currentConfig)
  }
  function update(configUpdate: ConfigUpdate) {
    if (typeof configUpdate === 'function') {
      currentConfig = configUpdate(currentConfig)
    } else {
      currentConfig = {
        ...currentConfig,
        ...configUpdate
      }
    }
    if (modalInstance) {
      Object.assign(modalInstance.component.props, currentConfig)
      modalInstance.component.update()
    }
  }

  const Wrapper = (props: ModalProps & { footer?: any; rootClassName?: string }) => {
    const footerNode = props.footer === undefined ? null : renderAnyNode(props.footer)
    return (
      <ConfigProvider prefixCls={PREFIX_CLS}>
        <Modal
          {...props}
          onUpdate:open={(v: boolean) => !v && close.apply(modalInstance)}
          footer={footerNode}
          rootClassName={props.rootClassName}
          wrapClassName={[props.wrapClassName, 'ui-liquid-glass-popup'].filter(Boolean).join(' ')}
          prefixCls={`${PREFIX_CLS}-modal`}
        >
          {renderAnyNode(options.content)}
        </Modal>
      </ConfigProvider>
    )
  }

  function render(props: ModalProps) {
    const vm = createVNode(Wrapper, { ...props })
    // 弹窗内容以裸 render 挂到 body 下的独立容器，脱离主应用树：vnode.appContext 为空时，
    // 组件实例退化到 emptyAppContext（app 为 null），内容组件 useI18n() 读取
    // appContext.app.__VUE_I18N_SYMBOL__ 即空指针崩溃（TypeError: Cannot read properties of
    // null；资源详情 / 条目成员资源等弹窗内容空白即此因）。与 app.mount 同源做法：渲染前从
    // 挂载容器取回主应用 appContext 回填，弹窗内 i18n / inject / 全局组件与指令恢复可用。
    const hostApp = (document.getElementById('app') as any)?.__vue_app__
    if (hostApp?._context) {
      vm.appContext = hostApp._context
    }
    vueRender(vm, container as any)
    return vm
  }

  modalInstance = render(currentConfig)

  return {
    destroy: close,
    close,
    update
  }
}

export default Modal

export { type ModalFuncProps, type ModalProps }
