// 账号管理（权限管理 → 账号管理）
// 操作列全部通过 useCrud 暴露的 onCreate / onUpdate / onToggleStatus / onRemove 调用
import { defineComponent, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import useCrud from '../../../hooks/useCrud'
import { useSearchTable, useTableAction } from '../../../components/search-table'
import { Button, Tag, message, Modal } from '@pkg/ui'
import { formatDate } from '../../../utils/date'
import {
  $accountCreate,
  $accountUpdate,
  $accountDelete,
  $accountUpdateStatus,
  $accountResetPassword,
  $accountUnbindGithub
} from '../../../api/account'
import { getRoleList, assignRolesToUser } from '../../../api/permission'
import { COMMON_STATUS_ON, COMMON_STATUS_OFF } from '../../../constants'
import './index.scss'

interface AccountRecord {
  id: string
  userName: string
  phoneNumber: string | null
  email: string | null
  roles?: { id: string; name: string; displayName?: string; status?: number }[]
  status: number
  createdAt: string
  githubId: number | null
  githubLogin: string | null
}

/** 管理员判定（双轨收敛 2026-11-19 §8.3）：isAdmin 数据列已删，由 user.roles 派生（含启用 admin 角色） */
const hasAdminRole = (record: AccountRecord): boolean =>
  (record.roles || []).some((r) => r.name === 'admin' && (r.status === undefined || r.status === 1))

/** 编辑表单态：roleIds 为多选角色（§7.2 随编辑表单一次提交） */
type AccountFormData = AccountRecord & { password?: string; roleIds?: string[] }

export default defineComponent({
  name: 'PermissionAccount',
  setup() {
    const { t } = useI18n()
    // 角色下拉候选项（页面加载即拉一次，供编辑弹窗多选）
    const roleOptions = ref<{ label: string; value: string }[]>([])
    getRoleList({ current: 1, size: 100 }).then((res) => {
      if (!res?.isSuccess?.()) return
      const records: Array<{ id: string; name: string; displayName?: string; status?: number }> =
        res.getData()?.records || []
      roleOptions.value = records.map((r) => ({
        label: `${r.displayName || r.name}${r.status !== 1 ? t('perm.account.roleDisabled') : ''}`,
        value: r.id
      }))
    })
    // 编辑回显基线：retrieve 时暂存原角色 id 集，提交时算 diff（无变动不发角色请求）
    let roleIdsBaseline: string[] = []

    // useCrud 必须先于 useSearchTable 声明，否则操作列闭包引用不到 onCreate / onUpdate
    const { onCreate, onUpdate, onToggleStatus, onRemove } = useCrud<AccountFormData>({
      title: () => t('perm.account.crudTitle'),
      defaultValue: () => ({
        id: '',
        userName: '',
        phoneNumber: '',
        email: '',
        status: COMMON_STATUS_ON,
        createdAt: '',
        password: '',
        githubId: null,
        githubLogin: null
      }),
      retrieve: (value) => {
        const record = value as AccountRecord
        roleIdsBaseline = (record.roles || []).map((r) => r.id)
        return { ...record, roleIds: [...roleIdsBaseline] } as AccountFormData
      },
      schema: (type) => ({
        type: 'object',
        properties: {
          userName: {
            title: t('perm.field.userName'),
            type: 'string',
            required: true,
            config: {
              placeholder: t('perm.field.userNamePh')
            }
          },
          phoneNumber: {
            title: t('perm.field.phone'),
            type: 'string',
            // 仅新建必填：存量用户大量 phone=null，update 也必填会把无手机号用户锁死在表单外
            // （2026-11-19 实测：编辑弹窗确定被「手机号必需」拦截，P2-2 角色分配无法提交）
            required: type === 'create',
            config: {
              placeholder: t('perm.field.phonePh')
            }
          },
          email: {
            title: t('perm.field.email'),
            type: 'string',
            // 后端 /api/user/create 不接受 email，新建时隐藏；编辑可改
            hidden: type === 'create',
            config: {
              placeholder: t('perm.field.emailPh')
            }
          },
          roleId: {
            title: t('perm.field.roleId'),
            type: 'number',
            // 后端 /api/user/create 不接受 roleId；改由 roleIds 多选随编辑表单提交（POST /api/role/assign）
            hidden: true,
            config: {
              placeholder: t('perm.field.roleIdPh')
            }
          },
          roleIds: {
            title: t('perm.field.role'),
            type: 'array',
            // 编辑弹窗多选下拉（§7.2 去穿梭框）；新建时隐藏（创建后在列表编辑分配）
            hidden: type === 'create',
            widget: 'select',
            config: {
              mode: 'multiple',
              options: roleOptions.value,
              placeholder: t('perm.field.rolePh')
            }
          },
          password: {
            title: t('perm.field.password'),
            type: 'string',
            required: type === 'create',
            // 编辑时隐藏密码字段；如需重置请走「重置密码」按钮
            hidden: type === 'update',
            config: {
              placeholder: t('perm.field.passwordPh'),
              // 密码框掩码输入（jsf string widget 将 config 剩余属性透传给 @pkg/ui Input）
              type: 'password',
              autocomplete: 'new-password'
            }
          }
        }
      }),
      onCreate: (value) =>
        $accountCreate({
          userName: value.userName,
          password: value.password,
          phoneNumber: value.phoneNumber ?? undefined
        }),
      onCreateSuccess: () => refresh(),
      onUpdate: async (value) => {
        // 先存资料；成功且角色有变化时再提交 diff（§7.2 一次提交、§8.2 走 POST /role/assign 唯一入口）
        // 空串 → undefined（不入请求体）：保留存量 null，不把 null 洗成 ''
        const res: any = await $accountUpdate(value.id, {
          userName: value.userName,
          phoneNumber: value.phoneNumber || undefined,
          email: value.email || undefined
        })
        if (!res || res.code !== 200) return res

        const nextIds: string[] = Array.isArray(value.roleIds) ? value.roleIds : []
        const changed =
          nextIds.length !== roleIdsBaseline.length ||
          nextIds.some((id) => !roleIdsBaseline.includes(id))
        if (changed) {
          // 角色保存失败：返回失败体走 useCrud 错误分支（区分文案，注明资料已保存）
          const roleRes: any = await assignRolesToUser({ userId: value.id, roleIds: nextIds })
          if (!roleRes || roleRes.code !== 200) {
            return {
              code: roleRes?.code || 500,
              msg: roleRes?.msg
                ? `${roleRes.msg}${t('perm.account.roleSavedSuffix')}`
                : t('perm.account.roleSaveFailedFull')
            }
          }
        }
        return res
      },
      onUpdateSuccess: () => refresh()
    })

    // 重置密码：二次确认后固定重置为 123456。
    // 加密方式：前端只传明文预设密码，由后端 UserService.resetPassword 统一 bcrypt.hash(password, 10)
    // 入库（登录侧按 $2b$ 前缀识别比对）。前端绝不自行 md5/明文入库，避免与现有 bcrypt 口径分叉。
    const RESET_PASSWORD = '123456'
    const confirmResetPassword = (record: AccountRecord) => {
      Modal.confirm({
        title: t('perm.account.resetTitle', { name: record.userName }),
        content: t('perm.account.resetContent', { password: RESET_PASSWORD }),
        okText: t('perm.account.resetOk'),
        okType: 'danger',
        async onOk() {
          try {
            const res: any = await $accountResetPassword(record.id, { password: RESET_PASSWORD })
            if (res?.code === 200 || res?.success) {
              message.success(res?.msg || t('perm.account.resetSuccess'))
              refresh()
              return Promise.resolve()
            }
            message.error(res?.msg || t('perm.account.resetFail'))
            return Promise.reject(res)
          } catch (e: any) {
            message.error(e?.message || t('perm.account.resetFail'))
            return Promise.reject(e)
          }
        }
      })
    }

    // 解绑 GitHub：管理侧代操作（自我解绑在安全设置页），确认后清绑定并刷新
    const confirmUnbindGithub = (record: AccountRecord) => {
      Modal.confirm({
        title: t('perm.account.unbindTitle'),
        content: t('perm.account.unbindContent', { name: record.userName }),
        okText: t('perm.account.unbindOk'),
        okType: 'danger',
        async onOk() {
          try {
            const res: any = await $accountUnbindGithub(record.id)
            if (res?.code === 200 || res?.success) {
              message.success(res?.msg || t('perm.account.unbindSuccess'))
              refresh()
              return Promise.resolve()
            }
            message.error(res?.msg || t('perm.account.unbindFail'))
            return Promise.reject(res)
          } catch (e: any) {
            message.error(e?.message || t('perm.account.unbindFail'))
            return Promise.reject(e)
          }
        }
      })
    }

    const { Table, refresh } = useSearchTable({
      requestURL: '/api/user/list',
      toolbar: () => (
        <Button type="primary" onClick={() => onCreate()}>
          {t('perm.account.add')}
        </Button>
      ),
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
      table: () => ({
        columns: [
          {
            title: t('perm.field.userName'),
            dataIndex: 'userName',
            width: 120
          },
          {
            title: t('perm.field.phone'),
            dataIndex: 'phoneNumber',
            width: 130,
            customRender: ({ text }) => text || '-'
          },
          {
            title: t('perm.field.email'),
            dataIndex: 'email',
            width: 200,
            customRender: ({ text }) => text || '-'
          },
          {
            title: t('perm.field.role'),
            dataIndex: 'roles',
            width: 180,
            customRender: ({ text }: { text: any[] }) => {
              if (!text || text.length === 0) {
                return <span class="role-cell-empty">-</span>
              }
              const visible = text.slice(0, 2)
              const rest = text.length > 2 ? text.length - 2 : 0
              return (
                <div class="role-tag-list">
                  {visible.map((role: any) => (
                    <Tag color={role.id === 'admin-role-id' ? 'primary' : 'default'} key={role.id}>
                      {role.displayName || role.name}
                    </Tag>
                  ))}
                  {rest > 0 && <Tag class="role-more-tag">+{rest}</Tag>}
                </div>
              )
            }
          },
          {
            title: t('perm.field.type'),
            dataIndex: 'roles',
            width: 90,
            customRender: ({ record }: { record: AccountRecord }) => {
              // 双轨收敛：由装配的 roles 派生管理员类型（isAdmin 列已删）
              const isAdmin = hasAdminRole(record)
              return <Tag color={isAdmin ? 'primary' : 'default'}>{isAdmin ? t('perm.account.admin') : t('perm.account.normal')}</Tag>
            }
          },
          {
            title: t('perm.account.channel'),
            dataIndex: 'githubId',
            width: 160,
            customRender: ({ record }: { record: AccountRecord }) => {
              if (!record.githubId) {
                return <Tag>{t('perm.account.passwordLogin')}</Tag>
              }
              return (
                <span class="channel-cell">
                  <Tag color="primary">GitHub</Tag>
                  {record.githubLogin && <span class="channel-cell-login">{record.githubLogin}</span>}
                </span>
              )
            }
          },
          {
            title: t('perm.field.status'),
            dataIndex: 'status',
            width: 90,
            customRender: ({ text }) => (
              <Tag color={text === COMMON_STATUS_ON ? 'success' : 'default'}>
                {text === COMMON_STATUS_ON ? t('perm.status.enable') : t('perm.status.disable')}
              </Tag>
            )
          },
          {
            title: t('perm.field.createdAt'),
            dataIndex: 'createdAt',
            width: 180,
            // 统一走公共函数 formatDate（北京时间口径，不受浏览器时区影响），
            // 避免展示后端原始 .000Z 串；与 workflow/blog 等页面保持一致。
            customRender: ({ text }) => formatDate(text) || '-'
          },
          {
            title: t('perm.field.actions'),
            width: 260,
            fixed: 'right',
            customRender: ({ record }: { record: AccountRecord }) => {
              const isAdmin = hasAdminRole(record)
              return useTableAction({
                list: [
                  {
                    title: t('perm.action.edit'),
                    type: 'default',
                    disabled: isAdmin,
                    onClick: () => onUpdate(record as any)
                  },
                  {
                    title: record.status === COMMON_STATUS_ON ? t('perm.status.disable') : t('perm.status.enable'),
                    type: record.status === COMMON_STATUS_ON ? 'danger' : 'default',
                    disabled: isAdmin,
                    onClick: () =>
                      onToggleStatus(
                        record.status as 0 | 1,
                        (next) => $accountUpdateStatus({ id: record.id, status: next as 0 | 1 }),
                        () => refresh()
                      )
                  },
                  {
                    title: t('perm.account.resetPwd'),
                    type: 'default',
                    disabled: isAdmin,
                    onClick: () => confirmResetPassword(record)
                  },
                  {
                    title: t('perm.account.unbind'),
                    type: 'danger',
                    // useTableAction 只消费 hidden（show 字段无消费逻辑，勿用）
                    hidden: !record.githubId,
                    disabled: isAdmin,
                    onClick: () => confirmUnbindGithub(record)
                  },
                  {
                    title: t('perm.action.delete'),
                    type: 'danger',
                    disabled: isAdmin,
                    onClick: () =>
                      onRemove(
                        () => $accountDelete(record.id),
                        () => refresh()
                      )
                  }
                ]
              })
            }
          }
        ]
      })
    })

    return () => <Table/>
  }
})
