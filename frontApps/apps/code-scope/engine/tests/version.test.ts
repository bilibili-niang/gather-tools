import { describe, expect, it } from 'vitest'
import { ANALYZER_VERSION } from '../src/index'

// 阶段 0 冒烟：引擎包可被测试进程加载、版本号符合 semver。
// B1/B2 规则表逐行用例自阶段 1 起 TDD 补齐（工作流 01 §7）。
describe('@code-scope/engine 冒烟', () => {
  it('导出合法的 semver 版本号', () => {
    expect(ANALYZER_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
