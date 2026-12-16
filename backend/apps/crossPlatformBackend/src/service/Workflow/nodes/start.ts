/**
 * 开始节点：工作流入口，定义入参变量清单（运行时由触发方填充）
 * 输出即入参对象本身，下游以 {{start.变量名}} 引用。
 */
import type { NodeExecutor } from '../types'

export const startNode: NodeExecutor = {
  type: 'start',
  name: '开始',
  icon: 'PlayCircle',
  group: 'flow',
  outputHint: '入参对象：运行时填写的 { 变量名: 值 }',
  configSchema: [
    {
      key: 'inputDefs',
      label: '入参变量清单',
      type: 'textarea',
      required: true,
      placeholder: '每行一个变量名，如：\nshareIds\nlimit',
      help: '每行一个变量名；运行时会弹出表单逐个填写'
    }
  ],
  async run(ctx) {
    // 入参对象由引擎放在 vars.start；本节点只校验声明与实参的一致性
    const declared = String(ctx.config.inputDefs || '')
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
    const actual = ctx.vars.__input__ || {}
    const missing = declared.filter(name => actual[name] === undefined || actual[name] === null || actual[name] === '')
    if (missing.length) throw new Error(`入参未填写：${missing.join('、')}`)
    return { ...actual }
  }
}
