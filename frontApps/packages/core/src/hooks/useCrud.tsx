import { ref } from 'vue'
import type { SchemaFormModalOptions } from './useSchemaFormModal'
import useSchemaFormModal from './useSchemaFormModal'
import { useRequestErrorMessage } from './useRequestErrorMessage'
import { message, Modal } from '@pkg/ui'
import { COMMON_STATUS_OFF, COMMON_STATUS_ON } from '../constants'
import { coreT } from '../locale'
import type { CommonStatus, UseCrudOptions } from '../types'

/**
 * title 类型收窄：字符串原样 / 函数在弹窗打开时求值（i18n 场景：语言切换后下一次打开即新语言）
 */
const resolveTitle = (v?: string | (() => string)): string | undefined =>
  typeof v === 'function' ? v() : v

const useCrud = <T = any>(options: UseCrudOptions<T>) => {
  const schema = typeof options.schema === 'function' ? options.schema : (type: 'create' | 'update') => options.schema

  const dataRef = ref<T | null>(null)
  const typeRef = ref<'' | 'create' | 'update'>('')

  const onCreate = (
    handler?: (value: T) => void | Promise<any>,
    onCreateSuccess?: (value: T) => void,
    defaultValue?: T
  ) => {
    typeRef.value = 'create'
    dataRef.value = (defaultValue ?? options.defaultValue?.() ?? null) as T | null

    const modalOptions: SchemaFormModalOptions = {
      title: resolveTitle(options.createTitle) ?? `新建${resolveTitle(options.title)}`,
      schema: schema('create'),
      data: dataRef.value,
      width: options?.fullScreen ? '100%' : (options.width ?? 620),
      fullScreen: options?.fullScreen,
      onChange: (data: T) => {
        dataRef.value = data as T
        options.onChange?.(data)
      },
      onOk: async (data: T) => {
        const formatedData = options.format?.(data as T) ?? data
        try {
          const res: any = await (handler ?? options.onCreate)?.(formatedData as T)
          if (!res) return Promise.resolve(undefined)
          if (res.code === 200) {
            message.success(res.msg || coreT('perm.crud.createOk'))
            ;(onCreateSuccess ?? options.onCreateSuccess)?.(res.data)
            return Promise.resolve(res)
          } else {
            useRequestErrorMessage(res)
            return Promise.reject(res)
          }
        } catch (err) {
          useRequestErrorMessage(err)
          return Promise.reject(err)
        }
      },
      onCancel: () => {
        typeRef.value = ''
      }
    }

    useSchemaFormModal(modalOptions)
  }

  const onUpdate = (
    value: T,
    handler?: (value: T) => void | Promise<any>,
    onUpdateSuccess?: (value: T) => void,
    prefixText?: string | null
  ) => {
    typeRef.value = 'update'
    dataRef.value = (options.retrieve ? options.retrieve(value) : value) ?? (options.defaultValue?.() as T) ?? null

    const modalOptions: SchemaFormModalOptions = {
      title: resolveTitle(options.updateTitle) ?? `${prefixText === null ? '' : prefixText || coreT('perm.action.edit')}${resolveTitle(options.title)}`,
      schema: schema('update'),
      data: dataRef.value,
      width: options?.fullScreen ? '100%' : (options.width ?? 620),
      fullScreen: options?.fullScreen,
      onChange: (data: T) => {
        dataRef.value = data as T
        options.onChange?.(data)
      },
      onOk: async (data: T) => {
        const formatedData = options.format?.(data as T) ?? data
        try {
          const res: any = await (handler ?? options.onUpdate)?.(formatedData as T)
          if (!res) return Promise.resolve(undefined)
          if (res.code === 200) {
            message.success(res.msg || coreT('perm.crud.editOk'))
            ;(onUpdateSuccess ?? options.onUpdateSuccess)?.(res.data)
            return Promise.resolve(res)
          } else {
            useRequestErrorMessage(res)
            return Promise.reject(res)
          }
        } catch (err) {
          useRequestErrorMessage(err)
          return Promise.reject(err)
        }
      },
      onCancel: () => {
        typeRef.value = ''
      }
    }

    useSchemaFormModal(modalOptions)
  }

  const onToggleStatus = async (
    status: CommonStatus,
    handler?: (status: CommonStatus) => void | Promise<any>,
    onToggleSuccess?: (status: CommonStatus) => void
  ) => {
    try {
      const value = status === COMMON_STATUS_ON ? COMMON_STATUS_OFF : COMMON_STATUS_ON
      const res: any = await (handler ?? options.onToggleStatus)?.(value as CommonStatus)
      if (!res) return Promise.resolve(undefined)
      if (res.code === 200) {
        message.success(res.msg || coreT('perm.crud.toggleOk'))
        ;(onToggleSuccess ?? options.onToggleSuccess)?.(value as CommonStatus)
        return Promise.resolve(res)
      } else {
        useRequestErrorMessage(res)
        return Promise.reject(res)
      }
    } catch (err) {
      useRequestErrorMessage(err)
      return Promise.reject(err)
    }
  }

  const onRemove = (handler?: () => void | Promise<any>, onRemoveSuccess?: (value: any) => void) => {
    Modal.confirm({
      title: options.removeTitle ?? `删除${options.title}`,
      content: '该操作无法撤销，确定要删除吗？',
      onOk: async () => {
        try {
          const res: any = await (handler ?? options.onRemove)?.()
          if (!res) return Promise.resolve(undefined)
          if (res.code === 200) {
            message.success(res.msg || '删除成功')
            ;(onRemoveSuccess ?? options.onRemoveSuccess)?.(res.data)
            return Promise.resolve(res)
          } else {
            useRequestErrorMessage(res)
            return Promise.resolve(res)
          }
        } catch (err) {
          useRequestErrorMessage(err)
          return Promise.resolve(err)
        }
      }
    })
  }

  const onRead = (value: T) => {
    dataRef.value = value as T
    useSchemaFormModal({
      title: `查看${options.title}`,
      schema: schema('update'),
      data: dataRef.value,
      width: options.width ?? 620,
      readonly: true
    })
  }

  return {
    dataRef,
    typeRef,
    onCreate,
    onUpdate,
    onToggleStatus,
    onRemove,
    onRead
  }
}

export default useCrud
