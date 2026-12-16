/**
 * 模板文本节点：字符串插值（{{引用}} 拼装上下文/提示词）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { interpolateText } from '../utils/template'

export const templateNode: NodeExecutor = {
  type: 'template',
  name: '模板文本',
  icon: 'FileText',
  group: 'data',
  outputHint: '{ text }',
  configSchema: [
    {
      key: 'text',
      label: '模板内容',
      type: 'textarea',
      required: true,
      placeholder: '支持 {{上游引用}}，如：\n以下是 {{shareQuery.items}} 的简介，请翻译成中文'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['text'])
    return { text: interpolateText(String(ctx.config.text), ctx.vars) }
  }
}
