/**
 * 从 LLM 文本中提取 JSON 对象（容忍 ```json 围栏与前后噪声）
 *
 * 范式来源：service/AiQuiz/index.ts 的 extractJson（2026-10-28 单测加固版）。
 * 抽到 Workflow/utils 供各研判节点共用——2026-11-30 切小米 MiMo 后，
 * 模型偶发在 JSON 主体后附带尾随文字，裸 JSON.parse 抛
 * "Unexpected non-whitespace character after JSON"，导致新闻聚合研判间歇失败。
 *
 * 策略：
 * - 优先取 ``` 围栏内容（大小写不敏感，json 标记可选）
 * - 逐个 `{` 作为候选起点（前置说明可能含 {...} 伪 JSON 需跳过），对每个起点
 *   逐次尝试「到第 N 个 `}` 为止」的片段，首个合法 JSON 即采纳
 *   （不能直接用 lastIndexOf('}')——尾随文字含 } 会切出非法片段）
 *
 * 注意：只提取对象（{...}）。本仓 LLM 研判输出契约均为对象，不含顶层数组。
 */
export function extractJson<T = any>(text: string): T {
  const rawText = String(text ?? '')
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = (fenced ? fenced[1] : rawText).trim()
  // 逐个 { 作为候选起点：前置说明含 {xxx} 伪 JSON 时，首个起点会失败，需换下一个
  let start = raw.indexOf('{')
  while (start >= 0) {
    let end = raw.indexOf('}', start)
    while (end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T
      } catch {
        end = raw.indexOf('}', end + 1)
      }
    }
    start = raw.indexOf('{', start + 1)
  }
  throw new Error('LLM 输出中未找到 JSON')
}
