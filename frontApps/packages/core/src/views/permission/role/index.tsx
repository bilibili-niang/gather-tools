/**
 * 角色管理业务页面
 * 上游使用：apps/admin/src/views/permission/role/index.tsx
 * 职责：角色列表、新增、编辑、分配权限与删除
 * 数据源：/api/role/list
 * 子流程：角色弹窗、角色权限分配弹窗
 */
import {
  defineComponent
} from 'vue'
import {
  useSearchTable,
  useTableAction
} from '../../../components/search-table'
import {Button, Tag} from '@pkg/ui'
import {useI18n} from 'vue-i18n'
import {commonDelete} from '@pkg/utils'
import {formatDate} from '../../../utils/date'
import {
  createRole,
  updateRole,
  deleteRole,
  type CreateRoleData
} from '../../../api/permission'
import {onCreate, onUpdate} from './modal'
import openRolePermissionModal from './permModal'

export default defineComponent({
  name: 'PermissionRole',
  setup() {
    const { t } = useI18n()
    const {
      Table,
      refresh
    } = useSearchTable({
      requestURL: "/api/role/list",
      // 新增角色按钮｜i18n: perm.role.add
      toolbar: () => (
        <Button
          type="primary"
          onClick={() => {
            onCreate(async (data: CreateRoleData) => {
              await createRole(data)
              refresh()
            })
          }}
        >
          {t('perm.role.add')}
        </Button>
      ),
      // 表格列定义：角色名（perm.field.roleName）、展示名（perm.field.displayName）、描述（perm.field.description）、状态（perm.field.status）、默认（perm.field.isDefault）、创建时间（perm.field.createdAt）、操作（perm.field.actions）
      table: () => ({
        columns: [
          {
            title: t('perm.field.roleName'),
            dataIndex: 'name',
            width: 150
          },
          {
            title: t('perm.field.displayName'),
            dataIndex: 'displayName',
            width: 150
          },
          {
            title: t('perm.field.description'),
            dataIndex: 'description',
            ellipsis: true
          },
          {
            title: t('perm.field.status'),
            dataIndex: 'status',
            width: 100,
            customRender: ({text}) => {
              return (
                <Tag
                  color={text === 1 ? 'success' : 'default'}>
                  {text === 1 ? t('perm.status.on') : t('perm.status.disable')}
                </Tag>
              )
            }
          },
          {
            title: t('perm.field.isDefault'),
            dataIndex: 'isDefault',
            width: 100,
            customRender: ({text}) => {
              return text ?
                <Tag color="blue">{t('perm.common.yes')}</Tag> :
                <Tag>{t('perm.common.no')}</Tag>
            }
          },
          {
            title: t('perm.field.createdAt'),
            dataIndex: 'createdAt',
            width: 180,
            // 统一走公共函数 formatDate（北京时间口径），避免展示后端原始 .000Z 串
            customRender: ({text}) => formatDate(text) || '-'
          },
          {
            title: t('perm.field.actions'),
            width: 260,
            fixed: 'right',
            // 操作按钮：编辑（perm.action.edit）、分配权限（perm.role.assign）、删除（perm.action.delete）
            customRender: ({record}) => {
              return useTableAction({
                list: [
                  {
                    title: t('perm.action.edit'),
                    type: 'default',
                    onClick: () => {
                      onUpdate(
                        record,
                        async (data: Partial<CreateRoleData>) => {
                          await updateRole(record.id, data)
                          refresh()
                        }
                      )
                    }
                  },
                  {
                    // 权限体系重建 P2-1：双 tab 权限树弹窗（加载失败不开窗，内部处理）
                    title: t('perm.role.assign'),
                    type: 'default',
                    onClick: () => {
                      openRolePermissionModal(record, refresh)
                    }
                  },
                  {
                    title: t('perm.action.delete'),
                    type: 'danger',
                    disabled: record.isDefault,
                    onClick: () => {
                      commonDelete(
                        {
                          id: record.id,
                          name: record.displayName
                        },
                        (id: string) => deleteRole(id),
                        refresh
                      )
                    }
                  }
                ]
              })
            }
          }
        ]
      })
    })

    return () => (
      <>
        <Table/>
      </>
    )
  }
})
