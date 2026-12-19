/**
 * 账号管理业务页面
 * 所属业务：权限 / 账号管理
 * 上游使用：apps/admin/src/views/permission/account/index.tsx
 * 数据源：/api/user/list
 * 操作接口：账号创建、删除、启用 / 停用
 */
import { defineComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSearchTable, useTableAction } from '../../components/search-table'
import { STATUS_OPTIONS } from '@pkg/config'
import { Button, Tag, Switch, message, Modal } from '@pkg/ui'
import { onCreate, onUpdate } from './modal'
import { $accountCreate, $accountDelete, $accountUpdateStatus } from '../../api'
import { commonDelete } from '@pkg/utils'

export default defineComponent({
  name: 'AccountPage',
  setup() {
    const { t } = useI18n()
    const {
      Table
      , refresh
    } = useSearchTable({
      requestURL: '/api/user/list',
      // 新增账号按钮｜i18n: perm.account.add
      toolbar: () => <Button
        type="primary"
        onClick={() => {
          onCreate(data => {
            return $accountCreate(data)
          }, refresh)
        }}>{t('perm.account.add')}</Button>,
      // 筛选条件：账号名称｜i18n: perm.field.userName
      filter: () => ({
        list: [
          {
            key: 'userName',
            label: t('perm.field.userName'),
            type: 'input',
            fixed: true
          }
        ]
      }),
      // 表格列定义：账号名称（perm.field.userName）、账号（perm.field.account）、状态（perm.field.status）、操作（perm.field.actions）
      table: () => ({
        columns: [
          {
            title: t('perm.field.userName'),
            dataIndex: 'userName',
            width: 100
          },
          {
            title: t('perm.field.account'),
            dataIndex: 'phoneNumber',
            width: 100
          },
          {
            title: t('perm.field.status'),
            dataIndex: 'status',
            width: 90,
            customRender: ({ record }) => {
              return (
                <Tag
                  color={STATUS_OPTIONS.find(item => item.value === record.status)?.color}
                >
                  {record.status === 1 ? t('perm.status.on') : t('perm.status.off')}
                </Tag>
              )
            }
          },
          {
            title: t('perm.field.actions'),
            // 操作按钮：编辑（perm.action.edit）、停用（perm.status.disable）、启用（perm.status.enable）、删除（perm.action.delete）；管理员账号禁用操作
            customRender: ({ record }) => {
              // 双轨收敛（2026-11-19 §8.3）：isAdmin 列已删，由装配的 roles 派生
              const isAdmin = (record.roles || []).some(
                (r: { name: string; status?: number }) => r.name === 'admin' && (r.status === undefined || r.status === 1)
              )
              return useTableAction({
                list: [
                  {
                    title: t('perm.action.edit'),
                    type: 'default',
                    disabled: isAdmin,
                    onClick: () => {
                      onUpdate({
                          ...record,
                          isEditor: true
                        },
                        data => {
                          return $accountCreate(data)
                        },
                        refresh)
                    }
                  },
                  {
                    title: t('perm.status.disable'),
                    type: 'danger',
                    disabled: isAdmin,
                    show: record.status !== 0,
                    onClick: () => {
                      Modal.confirm({
                        title: t('perm.basic.disableConfirm'),
                        content: t('perm.basic.disableContent', { name: record.userName }),
                        async onOk() {
                          try {
                            const res = await $accountUpdateStatus({ id: record.id, status: 0 })
                            if (res.success) {
                              message.success(t('perm.basic.disableOk'))
                              refresh()
                            } else {
                              message.error(res.msg || t('perm.basic.disableFail'))
                            }
                          } catch (e: any) {
                            message.error(e?.message || t('perm.basic.disableFail'))
                          }
                        }
                      })
                    }
                  },
                  {
                    title: t('perm.status.enable'),
                    type: 'default',
                    disabled: isAdmin,
                    show: record.status === 0,
                    onClick: async () => {
                      try {
                        const res = await $accountUpdateStatus({ id: record.id, status: 1 })
                        if (res.success) {
                          message.success(t('perm.basic.enableOk'))
                          refresh()
                        } else {
                          message.error(res.msg || t('perm.basic.enableFail'))
                        }
                      } catch (e: any) {
                        message.error(e?.message || t('perm.basic.enableFail'))
                      }
                    }
                  },
                  {
                    title: t('perm.action.delete'),
                    type: 'danger',
                    disabled: isAdmin,
                    onClick: () => {
                      commonDelete({
                        id: record.id,
                        name: record.userName
                      }, (id: string) => $accountDelete(id), refresh)
                    }
                  }
                ]
              })
            }
          }
        ]
      })

    })

    return () => {
      return <Table/>
    }
  }
})

