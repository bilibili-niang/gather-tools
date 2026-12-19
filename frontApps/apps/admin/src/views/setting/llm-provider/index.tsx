/**
 * AI 供应商管理（/setting/llm-provider，2026-11-09）
 * 简单标准 CRUD：useCrud（编辑弹窗）+ useSearchTable（use-crud-form 分级规则①）。
 * 通道内置固定 4 条（stepfun/glm/litellm/m3，对应 llmClient 适配器注册表），无新增/删除场景；
 * 行内动作：连通测试 / 设为默认 / 启停（useTableAction）。改配置下一轮 LLM 任务即生效。
 */
import { defineComponent } from 'vue'
import { useI18n } from "vue-i18n";
import { useCrud, useSearchTable, useTableAction } from '@pkg/core'
import { Tag, message } from '@pkg/ui'
import {
  updateLlmProviderSilent,
  setDefaultLlmProvider,
  toggleLlmProvider,
  testLlmProvider,
  LLM_ADAPTER_MODEL,
  type LlmProviderConfig
} from '@/api/llm-provider'
import type { RouteMeta } from '@/router/routeMeta'
import './index.scss'

export const routeMeta: RouteMeta = {
  title: 'AI 供应商',
  description: '管理 LLM 供应商通道与密钥，支持切换默认供应商。',
  keywords: ['AI 供应商', 'LLM', '智谱', 'StepFun', '工作流'],
  order: 11,
  requiresAuth: true,
  role: 'admin',
  fillHeight: true
}

export default defineComponent({
  name: 'LlmProviderSetting',
  setup() {
    const { t } = useI18n();
    // useCrud 必须先于 useSearchTable 声明（操作列闭包引用 onUpdate）
    // 契约：useCrud 成功判定是 envelope 形态（res.code === 200）且 onOk resolve 即关窗、reject 即保窗，
    // 故走 Silent 变体 api——失败 reject 冒泡由 useCrud 统一弹错且弹窗不关，成功转 envelope 单次提示
    const { onUpdate } = useCrud<Partial<LlmProviderConfig>>({
      title: '供应商',
      updateTitle: '编辑供应商',
      schema: (type) => ({
        type: 'object',
        properties: {
          name: {
            title: '名称',
            type: 'string',
            required: true,
            config: { placeholder: '供应商显示名称' }
          },
          // 通道内置不可改，不进表单；密钥留空沿用库中原值（后端 normalizeApiKey 处理）
          apiKey: {
            title: '密钥',
            type: 'string',
            required: false,
            hidden: type === 'create',
            config: { placeholder: '留空沿用原密钥，粘贴新密钥即覆盖' }
          }
        }
      }),
      onUpdate: async (value) => {
        const res = await updateLlmProviderSilent(value.id!, { name: value.name!, apiKey: value.apiKey ?? '' })
        return { code: 200, msg: '更新 AI 供应商成功', data: res.getData() }
      },
      onUpdateSuccess: () => refresh()
    })

    const handleSetDefault = async (row: LlmProviderConfig) => {
      await setDefaultLlmProvider(row.id)
      refresh()
    }

    const handleToggle = async (row: LlmProviderConfig) => {
      await toggleLlmProvider(row.id, !row.isEnabled)
      refresh()
    }

    const handleTest = async (row: LlmProviderConfig) => {
      // 固定 key 复用同一 toast（§17.2），结束按业务结果切换 success/error
      message.loading({ key: 'llm-provider-test', content: `测试中 · ${row.name}`, duration: 0 })
      try {
        const res = await testLlmProvider(row.id)
        if (!res?.isSuccess()) {
          message.destroy('llm-provider-test')
          return
        }
        const data = res.getData()
        if (data?.success) {
          message.success({ key: 'llm-provider-test', content: data.message })
        } else {
          message.error({ key: 'llm-provider-test', content: data?.message || '测试失败' })
        }
      } catch {
        message.destroy('llm-provider-test')
      }
    }

    const { Table, refresh } = useSearchTable({
      key: 'llm-provider-list',
      className: 'llm-provider-list',
      requestURL: '/api/llm/providers',
      table: () => ({
        columns: [
          { dataIndex: 'name', title: '名称' },
          { dataIndex: 'adapter', title: '通道', width: 90 },
          {
            dataIndex: 'model',
            title: '默认模型',
            width: 200,
            customRender: ({ record }: { record: LlmProviderConfig }) => LLM_ADAPTER_MODEL[record.adapter] || '随通道'
          },
          {
            dataIndex: 'apiKey',
            title: '密钥',
            width: 110,
            customRender: ({ text }: { text: string }) => text || '未配置'
          },
          {
            dataIndex: 'isDefault',
            title: '默认',
            width: 80,
            customRender: ({ record }: { record: LlmProviderConfig }) =>
              record.isDefault ? <Tag color="primary">{t("setting.provider.tagDefault")}</Tag> : '-'
          },
          {
            dataIndex: 'isEnabled',
            title: '状态',
            width: 90,
            customRender: ({ record }: { record: LlmProviderConfig }) => (
              <Tag color={record.isEnabled ? 'success' : 'default'}>{record.isEnabled ? '启用' : '已禁用'}</Tag>
            )
          },
          {
            title: '操作',
            width: 230,
            fixed: 'right',
            customRender: ({ record }: { record: LlmProviderConfig }) =>
              useTableAction({
                list: [
                  { title: '测试', onClick: () => handleTest(record) },
                  ...(record.isDefault || !record.isEnabled ? [] : [{ title: '设为默认', onClick: () => handleSetDefault(record) }]),
                  { title: record.isEnabled ? '禁用' : '启用', onClick: () => handleToggle(record) },
                  { title: '编辑', onClick: () => onUpdate({ ...record }) }
                ]
              })
          }
        ]
      })
    })

    return () => <Table />
  }
})
