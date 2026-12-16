// 数学表达式求值内核（W2 math-evaluator，纯函数）
// tokenizer + shunting-yard + RPN 求值；支持四则/幂/取余/括号/函数/常量，三角函数为角度制

import { bridgeT } from '@pkg/utils'

type Token =
  | { type: 'number'; value: number }
  | { type: 'identifier'; name: string }
  | { type: 'operator'; name: string }
  | { type: 'leftParen' }
  | { type: 'rightParen' }
  | { type: 'comma' }

/** 函数表（角度制三角，log=常用对数，ln=自然对数） */
const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin((x * Math.PI) / 180),
  cos: (x) => Math.cos((x * Math.PI) / 180),
  tan: (x) => Math.tan((x * Math.PI) / 180),
  asin: (x) => (Math.asin(x) * 180) / Math.PI,
  acos: (x) => (Math.acos(x) * 180) / Math.PI,
  atan: (x) => (Math.atan(x) * 180) / Math.PI,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  ln: Math.log,
  log: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b)
}

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E }

const PRECEDENCE: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3, 'u-': 4 }

function tokenize(input: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const isDigit = (ch: string) => ch >= '0' && ch <= '9'
  while (i < input.length) {
    const ch = input[i]
    if (ch === ' ' || ch === '\t' || ch === '\n') {
      i += 1
      continue
    }
    if (isDigit(ch) || (ch === '.' && isDigit(input[i + 1] ?? ''))) {
      let j = i
      while (j < input.length && (isDigit(input[j]) || input[j] === '.')) j += 1
      // 科学计数法 1e3 / 1.2e-4
      if ((input[j] === 'e' || input[j] === 'E') && /[0-9+-]/.test(input[j + 1] ?? '')) {
        j += 1
        if (input[j] === '+' || input[j] === '-') j += 1
        while (j < input.length && isDigit(input[j])) j += 1
      }
      const value = Number(input.slice(i, j))
      if (!Number.isFinite(value)) throw new Error(bridgeT('tools.ui.utils.math.badNumber', { s: input.slice(i, j) }))
      tokens.push({ type: 'number', value })
      i = j
      continue
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let j = i
      while (j < input.length && /[a-zA-Z_0-9]/.test(input[j])) j += 1
      tokens.push({ type: 'identifier', name: input.slice(i, j).toLowerCase() })
      i = j
      continue
    }
    if (ch === '(') {
      tokens.push({ type: 'leftParen' })
      i += 1
      continue
    }
    if (ch === ')') {
      tokens.push({ type: 'rightParen' })
      i += 1
      continue
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' })
      i += 1
      continue
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ type: 'operator', name: ch })
      i += 1
      continue
    }
    throw new Error(bridgeT('tools.ui.utils.math.badChar', { c: ch }))
  }
  return tokens
}

/** 中缀 → RPN（shunting-yard），识别一元负号为 u- */
function toRpn(tokens: Token[]): Token[] {
  const output: Token[] = []
  const stack: Token[] = []
  let prev: Token | null = null

  for (const token of tokens) {
    switch (token.type) {
      case 'number':
        output.push(token)
        break
      case 'identifier':
        if (token.name in FUNCTIONS) {
          stack.push(token)
        } else if (token.name in CONSTANTS) {
          output.push({ type: 'number', value: CONSTANTS[token.name] })
        } else {
          throw new Error(bridgeT('tools.ui.utils.math.unknownIdent', { n: token.name }))
        }
        break
      case 'operator': {
        // 一元负号：表达式开头 / 左括号 / 逗号 / 运算符之后
        const isUnary =
          token.name === '-' &&
          (!prev || prev.type === 'leftParen' || prev.type === 'comma' || prev.type === 'operator')
        const name = isUnary ? 'u-' : token.name
        while (stack.length > 0) {
          const top = stack[stack.length - 1]
          if (top.type === 'operator' && PRECEDENCE[top.name] >= PRECEDENCE[name] && top.name !== '^' && name !== 'u-') {
            output.push(stack.pop() as Token)
          } else {
            break
          }
        }
        stack.push({ type: 'operator', name })
        break
      }
      case 'leftParen':
        stack.push(token)
        break
      case 'comma':
        while (stack.length > 0 && stack[stack.length - 1].type !== 'leftParen') {
          output.push(stack.pop() as Token)
        }
        if (stack.length === 0) throw new Error(bridgeT('tools.ui.utils.math.parenMismatch'))
        break
      case 'rightParen':
        while (stack.length > 0 && stack[stack.length - 1].type !== 'leftParen') {
          output.push(stack.pop() as Token)
        }
        if (stack.length === 0) throw new Error(bridgeT('tools.ui.utils.math.parenMismatch'))
        stack.pop() // 弹出左括号
        if (stack.length > 0 && stack[stack.length - 1].type === 'identifier') {
          output.push(stack.pop() as Token)
        }
        break
    }
    prev = token
  }
  while (stack.length > 0) {
    const top = stack.pop() as Token
    if (top.type === 'leftParen') throw new Error(bridgeT('tools.ui.utils.math.parenMismatch'))
    output.push(top)
  }
  return output
}

function evalRpn(rpn: Token[]): number {
  const stack: number[] = []
  for (const token of rpn) {
    if (token.type === 'number') {
      stack.push(token.value)
    } else if (token.type === 'identifier') {
      const fn = FUNCTIONS[token.name]
      if (!fn) throw new Error(bridgeT('tools.ui.utils.math.unknownFn', { n: token.name }))
      // 全部函数固定 2 参（min/max）或 1 参
      const arity = token.name === 'min' || token.name === 'max' ? 2 : 1
      if (stack.length < arity) throw new Error(bridgeT('tools.ui.utils.math.fnArgMissing', { n: token.name }))
      const args = stack.splice(stack.length - arity, arity)
      const value = fn(...args)
      if (!Number.isFinite(value)) throw new Error(bridgeT('tools.ui.utils.math.fnOverflow', { n: token.name }))
      stack.push(value)
    } else if (token.type === 'operator') {
      if (token.name === 'u-') {
        const a = stack.pop()
        if (a === undefined) throw new Error(bridgeT('tools.ui.utils.math.incomplete'))
        stack.push(-a)
        continue
      }
      const b = stack.pop()
      const a = stack.pop()
      if (a === undefined || b === undefined) throw new Error(bridgeT('tools.ui.utils.math.incomplete'))
      switch (token.name) {
        case '+': stack.push(a + b); break
        case '-': stack.push(a - b); break
        case '*': stack.push(a * b); break
        case '/':
          if (b === 0) throw new Error(bridgeT('tools.ui.utils.math.divZero'))
          stack.push(a / b)
          break
        case '%':
          if (b === 0) throw new Error(bridgeT('tools.ui.utils.math.divZero'))
          stack.push(a % b)
          break
        case '^': stack.push(a ** b); break
        default: throw new Error(bridgeT('tools.ui.utils.math.unknownOp', { o: token.name }))
      }
    }
  }
  if (stack.length !== 1) throw new Error(bridgeT('tools.ui.utils.math.incomplete'))
  return stack[0]
}

/** 求值主入口；非法表达式抛 Error（message 可直接展示） */
export function evaluateExpression(input: string): number {
  const trimmed = input.trim()
  if (!trimmed) throw new Error(bridgeT('tools.ui.utils.math.needExpr'))
  return evalRpn(toRpn(tokenize(trimmed)))
}
