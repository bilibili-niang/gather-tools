// 小程序导航装修列表
import { defineComponent } from 'vue'
import { Button, Tag } from '@pkg/ui'
import { COMMON_STATUS_ON, useSearchTable, useTableAction } from '@pkg/core'
import { $deleteNavigation, $updateNavigation } from '../../../api'
import { STATUS_OPTIONS } from '@pkg/config'
import { createNavigation, updateNavigation } from './modal'
import { commonDelete, reqResolve } from '@pkg/utils'

// 装修域 scene 统一口径：与应用 env 保持一致（后台写入什么场景，客户端就读什么场景）
const DECORATE_SCENE = import.meta.env.VITE_APP_SCENE

export default defineComponent({
  setup() {
    const { Table, refresh } = useSearchTable({
      requestURL: '/api/navigation/list',
      onInterceptRequest: (params) => ({ ...params, scene: DECORATE_SCENE }),
      toolbar: (() => {
        return <div class="flex">
          <Button
            type="primary"
            onClick={() => {
              createNavigation(refresh)
            }}>
            新建页面
          </Button>
        </div>
      })(),
      filter: {
        list: [
          {
            key: 'name',
            label: '页面名称',
            type: 'input',
            fixed: true
          }
        ]
      },
      table: {
        columns: [
          {
            title: '页面名称',
            dataIndex: 'name',
            width: 100
          },
          {
            title: '编辑用户',
            dataIndex: 'editUser',
            width: 120
          },
          {
            title: '状态',
            dataIndex: 'status',
            customRender: ({ text }) => {
              return <Tag
                color={
                  STATUS_OPTIONS.find(item => item.value === text)?.color
                }
              >
                {STATUS_OPTIONS.find(item => item.value === text)?.label}
              </Tag>
            }
          },
          {
            title: '创建时间',
            dataIndex: 'createTime'
          },
          {
            title: '更新时间',
            dataIndex: 'updateTime'
          },
          {
            title: '操作',
            dataIndex: 'action',
            align: 'center',
            fixed: 'right',
            customRender: ({ text, record }) => {
              return useTableAction({
                list: [
                  {
                    title: '编辑',
                    type: 'default',
                    onClick: () => {
                      updateNavigation(record.id, refresh)
                    }
                  },
                  {
                    title: '开启',
                    disabled: record.status == COMMON_STATUS_ON,
                    onClick: () => {
                      reqResolve(
                        $updateNavigation(
                          record.id,
                          {
                            status: COMMON_STATUS_ON,
                            scene: DECORATE_SCENE
                          }
                        )
                      )
                        .reqToast({ successMsg: '已开启', errorMsg: '操作失败' })
                        .then(res => {
                          if (res) refresh()
                        })
                    }
                  },
                  {
                    title: '删除',
                    type: 'danger',
                    onClick: () =>
                      commonDelete(
                        { id: record.id, name: record.name },
                        (id: string) => $deleteNavigation(id),
                        refresh
                      )
                  },
                ]
              })
            }
          }
        ]
      }

    })

    return () => {
      return <Table/>
    }
  }
})
