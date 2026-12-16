/**
 * LLM 节点：调 llmClient 四通道适配器（provider 节点级覆盖），支持流式与 JSON 输出。
 * system 建议固化领域约束（如邮件 HTML 规范）——一次调好终身复用。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { chat, chatStream } from '@/service/Llm/llmClient'

import { interpolateText } from '../utils/template'
import { extractJson } from '../utils/extractJson'

export const llmNode: NodeExecutor = {
  type: 'llm',
  name: 'LLM 对话',
  icon: 'Robot',
  group: 'data',
  outputHint: '{ text, usage }；输出格式=JSON 时额外 { json }',
  configSchema: [
    {
      key: 'provider',
      label: '通道',
      type: 'select',
      required: false,
      help: '留空跟随默认供应商（AI 供应商页可切换默认）；选择则覆盖为该通道的启用供应商记录',
      options: []
    },
    { key: 'system', label: 'System 提示词', type: 'textarea', placeholder: '角色/输出约束/领域规范' },
    { key: 'user', label: 'User 提示词', type: 'textarea', required: true, placeholder: '支持 {{上游引用}} 插值' },
    {
      key: 'outputFormat',
      label: '输出格式',
      type: 'select',
      defaultValue: 'text',
      options: [
        { label: '纯文本', value: 'text' },
        { label: 'JSON（模型输出必须可解析，失败即节点错误）', value: 'json' }
      ]
    },
    { key: 'maxTokens', label: 'max_tokens', type: 'number', placeholder: '缺省走通道默认（32768）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['user'])
    const user = interpolateText(String(ctx.config.user), ctx.vars)
    const system = ctx.config.system ? interpolateText(String(ctx.config.system), ctx.vars) : ''
    const maxTokens = ctx.config.maxTokens ? Number(ctx.config.maxTokens) : undefined
    const provider = ctx.config.provider ? String(ctx.config.provider) : undefined
    const options = { system, user, maxTokens, provider }
    // 引擎注入 onDelta → 流式（llm_delta 逐字推 WS）；无 onDelta（单测/直调）→ 非流式
    // HTTP 451 censorship_blocked（2026-11-10 实测 StepFun 输出侧采样拦截）与输入侧拒审不同：
    // 输出审查随采样内容浮动，同一输入时拦时不拦——同通道等 2s 重试一次（用户约束：只使用
    // 指定的默认 AI 供应商，不做跨通道 fallback）。chatStream 是整段一次性回调（复用非流式
    // 实现），重试不会产生重复 delta。
    const callOnce = () => (ctx.onDelta ? chatStream(options, ctx.onDelta) : chat(options))
    const isCensorship = (e: unknown) => /451|censorship_blocked/i.test(String((e as any)?.message ?? e))
    let result
    try {
      result = await callOnce()
    } catch (e) {
      if (!isCensorship(e)) throw e
      await new Promise(resolve => setTimeout(resolve, 2000))
      result = await callOnce()
    }
    const out: Record<string, any> = { text: result.text, usage: result.usage ?? null }
    if (ctx.config.outputFormat === 'json') {
      try {
        out.json = extractJson(result.text)
      } catch {
        throw new NodeRunError(
          `输出格式要求 JSON 但模型输出不可解析（前 200 字：${result.text.slice(0, 200)}）——检查提示词约束或改用纯文本`
        )
      }
    }
    return out
  }
}
