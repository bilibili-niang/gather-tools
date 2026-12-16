/**
 * CodeScope 分析引擎入口。
 *
 * 阶段 0：仅暴露契约类型与版本号。引擎实现在阶段 1 按
 * A2 扫描 → B1 符号提取 → B2 引用解析 → B3 判定顺序 TDD 落地
 * （工作流 01 §5；B1/B2 规则表逐行用例先行）。
 */
export { ANALYZER_VERSION } from './types'
export type { EdgeKind, SourceFile, SymbolKind } from './types'
