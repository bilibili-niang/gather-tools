// 数据处理逻辑
// 注意:为避免与 @pkg/ui / @pkg/core 形成 ESM 循环依赖,
// 这里改为函数内 dynamic import,模块加载时不再触发反向依赖

// i18nBridge 无依赖纯模块,静态引入不构成反向依赖(.docs/11-25 多语言需求)
import { bridgeT } from './i18nBridge'

export const commonUpdate = async (
  recordId: string,
  v: boolean | object,
  requestFunction: Function,
  refresh?: Function
) => {
  const [{ message }, { useRequestErrorMessage }] = await Promise.all([
    import('@pkg/ui'),
    import('@pkg/core')
  ])
  requestFunction(
    recordId,
    typeof v === 'object'
      ? v
      : {
        status: v ? 1 : 0
      }
  )
    .then((res: any) => {
      if (res.success) {
        message.success(res.msg || '操作成功')
      } else {
        message.info(res.msg)
      }
    })
    .catch(useRequestErrorMessage)
    .finally(() => {
      refresh && refresh()
    })
}

/**
 * 通用删除
 * @param record 删除的数据：name/id 必填；tip 定制确认标题（默认「删除」）；
 *               successMsg 定制成功提示（传 '' 表示静默——api 层已 reqToast 的接口避免双重提示）；
 *               okText 定制确认按钮文案（默认「删除」）；customContent 渲染自定义内容区
 * @param deleteRequest 删除请求函数（接收 record.id；reqResolve 包装与原始 envelope 响应均兼容）
 * @param refresh 刷新（无论成败都会执行；失败提示由 useRequestErrorMessage 或 api 层 reqToast 统一处理）
 */
export const commonDelete = async (
  record: {
    name: string
    id: string | number
    tip?: string
    successMsg?: string
    okText?: string
    customContent?: Function
  },
  deleteRequest: Function,
  refresh: Function
) => {
  const [{ message, Modal }, { useRequestErrorMessage }] = await Promise.all([
    import('@pkg/ui'),
    import('@pkg/core')
  ])
  const tip = record.tip || bridgeT('core.delete.tip', '删除')
  Modal.confirm({
    title: bridgeT('core.delete.confirmTitle', `是否确认${tip}`, { tip }),
    // 删除属高危操作：禁点蒙层关闭（防连点误关后误以为无确认），
    // 默认焦点落在「取消」而非「确定」（防弹窗弹出后回车直接删除）
    maskClosable: false,
    autoFocusButton: 'cancel',
    okText: record.okText || bridgeT('core.delete.okText', '删除'),
    okType: 'danger',
    cancelText: bridgeT('core.confirm.cancel', '取消'),
    content: record.customContent?.(record) ? (
      record.customContent(record)
    ) : (
      // 默认内容走 i18n 纯文本插值(原 span 高亮随多语言收敛移除;customContent 路径不受影响)
      bridgeT('core.delete.content', `确定要{tip} {name} 吗？`, { tip, name: record.name })
    ),
    onOk: () => {
      Promise.resolve(deleteRequest(record.id))
        .then((res: any) => {
          // 响应形态兼容：
          // - reqResolve 包装 api：成功 resolve ResponseChain（无 success 字段，视为成功），
          //   失败 reject 进 catch；api 层已挂 reqToast 的失败 resolve null（错误已在 api 层弹出）
          // - 原始 envelope api（如 playHistory）：按 success 布尔判断
          if (res === null || res === undefined) return
          const isChain = typeof res.getData === 'function'
          const ok = isChain ? true : !!res?.success
          if (ok) {
            if (record.successMsg !== '') {
              message.success(record.successMsg || (isChain ? '' : res?.msg) || bridgeT('core.delete.success', '操作成功'))
            }
          } else {
            useRequestErrorMessage(res)
          }
        })
        .catch(useRequestErrorMessage)
        .finally(() => {
          refresh()
        })
    }
  })
}
