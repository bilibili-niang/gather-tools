/**
 * AiQuizService - AI 个性/人物分析出题答题业务（2026-10-27）
 * 需求：.docs/10-27/AI个性人物分析出题答题功能需求.md
 *
 * 分层：Controller → Service（本文件）→ schema/quiz/AiQuiz + service/Llm/llmClient。
 * 职责：会话生命周期（start/next/answer/analyze/detail）、匿名限频、LLM 出题与分析、后台列表/详情。
 * 幂等口径：next 按 questionsJson 当前长度出下一题；answer 同 index 覆盖；analyze 全量成功仅一次。
 */
import { randomBytes } from 'node:crypto'
import { literal } from 'sequelize'
import AiQuiz from '@/schema/quiz/AiQuiz'
import QuizQuestionBank from '@/schema/quiz/QuizQuestionBank'
import AiQuizRepository from '@/repository/AiQuizRepository'
import { chat, LlmContentRejectedError } from '@/service/Llm/llmClient'
import { getErrorMessage } from '@/types/controller'
import { info, error as logError } from '@/config/log4j'
import CronConfigRepository from '@/repository/CronConfigRepository'

// ==================== 主题注册表 ====================

export interface QuizTheme {
  key: string
  name: string
  description: string
  /** 出题人设（system prompt 注入） */
  personaPrompt: string
}

export const QUIZ_THEMES: QuizTheme[] = [
  {
    key: 'persona',
    name: '性格分析',
    description: '10 道情境选择题，剖析你的性格底色与行为模式',
    personaPrompt: '你是一位专业的性格测评出题官。题目为日常情境选择题，考察外向性、尽责性、开放性、宜人性、情绪稳定性等维度。'
  },
  {
    key: 'character',
    name: '人物人格分析',
    description: '「你会怎么做」情境题，测出你最像哪一类人格原型',
    personaPrompt: '你是一位人格原型测评出题官。题目以「遇到某情境你会怎么做」为主，用于把答题者映射到一种人格原型（如领导者/理想主义者/守护者/探索者等）。'
  },
  {
    key: 'love',
    name: '恋爱人格',
    description: '10 道恋爱情境题，解析你在亲密关系中的依恋与相处风格',
    personaPrompt: '你是一位亲密关系测评出题官。题目围绕恋爱与亲密关系中的典型情境，考察依恋风格、表达方式、冲突处理。题目保持健康正向，不出涉及伤害性的内容。'
  }
]

export const isQuizTheme = (key: string): QuizTheme | undefined => QUIZ_THEMES.find((t) => t.key === key)

export const QUIZ_QUESTION_COUNT = 10

// ==================== LLM 通道与每日分析限额 ====================

/** quiz 专属通道钉 glm（2026-10-27 生产事故：env 未设 PROVIDER 自动判定选中 key 已失效的
 *  stepfun（401 Incorrect API key），而容器里有效的 GLM key 闲置——用户侧功能不随全局通道漂移） */
const QUIZ_LLM_PROVIDER = 'glm'

/**
 * 每日分析限额（2026-10-28 题库化改造后语义调整）：出题改题库随机抽取零 LLM 消耗不再计数，
 * LLM 成本只剩 analyze（题目+用户选择传 AI 出报告）——每日 50 次总上限按分析计。
 * KV 持久化（cron_config），重启不丢，跨天归零。
 */
const QUIZ_DAILY_QUOTA_LIMIT = 50
const QUIZ_DAILY_QUOTA_KEY = 'ai_quiz_daily_quota'

const cronConfigRepo = new CronConfigRepository()

/** 北京墙钟日期（固定 UTC+8，数据库时区口径；toISOString 是 UTC，凌晨 0~8 点会错一天） */
const todayStr = (): string => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)

interface DailyQuota {
  date: string
  count: number
}

/** 今日已用出题次数（跨天自动归零读取） */
async function getTodayQuotaCount(): Promise<number> {
  const quota = await cronConfigRepo.getJson<DailyQuota>(QUIZ_DAILY_QUOTA_KEY, { date: '', count: 0 })
  return quota.date === todayStr() ? quota.count : 0
}

async function incrTodayQuotaBy(n: number): Promise<void> {
  const count = await getTodayQuotaCount()
  await cronConfigRepo.setJson(QUIZ_DAILY_QUOTA_KEY, { date: todayStr(), count: count + n }, 'AiQuiz 每日出题额度计数')
}


// ==================== 匿名限频（进程内滑动窗口） ====================

const RATE_LIMITS: Record<'start' | 'analyze', { windowMs: number; max: number }> = {
  start: { windowMs: 60_000, max: 5 },
  analyze: { windowMs: 60_000, max: 4 }
}

const rateBuckets = new Map<string, number[]>()

const checkRate = (kind: 'start' | 'analyze', ip: string): boolean => {
  const conf = RATE_LIMITS[kind]
  const now = Date.now()
  const key = `${kind}:${ip}`
  const arr = (rateBuckets.get(key) ?? []).filter((t) => now - t < conf.windowMs)
  if (arr.length >= conf.max) return false
  arr.push(now)
  rateBuckets.set(key, arr)
  // 简单防膨胀：桶过多时清理（低频清理即可）
  if (rateBuckets.size > 5000) {
    for (const [k, v] of rateBuckets) {
      if (v.every((t) => now - t > conf.windowMs)) rateBuckets.delete(k)
    }
  }
  return true
}

// ==================== LLM 结构化输出解析 ====================

/** 从 LLM 文本中提取 JSON 对象（容忍 ```json 围栏与前后噪声；导出仅供单测）
 *  尾部噪声含 `}` 时 lastIndexOf 会切出非法片段（2026-10-28 单测逮住）——
 *  从首个 `{` 起逐次尝试「到第 N 个 `}` 为止」的片段，首个合法 JSON 即采纳 */
export const extractJson = (text: string): any => {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const raw = (fenced ? fenced[1] : text).trim()
  const start = raw.indexOf('{')
  if (start < 0) throw new Error('LLM 输出中未找到 JSON')
  let end = raw.indexOf('}', start)
  while (end > start) {
    try {
      return JSON.parse(raw.slice(start, end + 1))
    } catch {
      end = raw.indexOf('}', end + 1)
    }
  }
  throw new Error('LLM 输出中未找到 JSON')
}

interface _GenQuestion {
  question: string
  options: string[]
}

// （2026-10-28 题库化改造：出题改题库随机抽取，LLM 只用于 analyze——genAllQuestions*/genQuestion* 已随逐题/整卷模式移除）

interface QuizAnalysis {
  title: string
  dimensions: Array<{ name: string; score: number; comment: string }>
  summary: string
}

const ANALYSIS_SCHEMA_HINT =
  '严格输出 JSON（不要输出任何其他文字）：{"title":"人格类型标题(8字内)","dimensions":[{"name":"维度名","score":0到100整数,"comment":"该维度解读(40~80字)"}],"summary":"综合分析总结(120~200字,第二人称)"}，dimensions 固定 4 个维度。'

const analyzeOnce = async (theme: QuizTheme, nickname: string, qas: Array<{ question: string; options: string[]; text: string }>): Promise<QuizAnalysis> => {
  const qaText = qas
    .map((qa, i) => `${i + 1}. ${qa.question}\n   选择：${qa.text}`)
    .join('\n')
  const { text } = await chat({
    provider: QUIZ_LLM_PROVIDER,
    system: `${theme.personaPrompt} 现在切换为分析官角色。${ANALYSIS_SCHEMA_HINT}`,
    user: `测试主题：${theme.name}\n${nickname ? `答题者昵称：${nickname}\n` : ''}答题记录：\n${qaText}\n\n请给出分析结果。`,
    maxTokens: 2000
  })
  const obj = extractJson(text)
  const dims = Array.isArray(obj.dimensions) ? obj.dimensions : []
  const okDims = dims
    .map((d: any) => ({ name: String(d.name || ''), score: Math.max(0, Math.min(100, Math.round(Number(d.score) || 0))), comment: String(d.comment || '') }))
    .filter((d: any) => d.name && d.comment)
  if (!obj.title || okDims.length < 3 || !obj.summary) throw new Error('LLM 分析格式不合规')
  return { title: String(obj.title), dimensions: okDims, summary: String(obj.summary) }
}

const analyzeWithRetry = async (theme: QuizTheme, nickname: string, qas: Array<{ question: string; options: string[]; text: string }>): Promise<QuizAnalysis> => {
  try {
    return await analyzeOnce(theme, nickname, qas)
  } catch (e) {
    if (e instanceof LlmContentRejectedError) throw e
    logError(`[AiQuiz] 分析失败（重试一次）: ${getErrorMessage(e)}`)
    return await analyzeOnce(theme, nickname, qas)
  }
}

// ==================== 业务方法 ====================

class AiQuizService {
  /** 创建会话：题库按主题随机抽 10 题（零 LLM 消耗，秒回）；出题失败/题库不足显式报错 */
  async start(themeKey: string, nickname: string | undefined, ip: string) {
    if (!checkRate('start', ip)) throw new BusinessRateError('操作过于频繁，请稍后再试')
    const theme = isQuizTheme(themeKey)
    if (!theme) throw new BusinessError('未知测试主题')
    const cleanNickname = (nickname || '').trim().slice(0, 32) || undefined
    const pool = await QuizQuestionBank.findAll({
      where: { theme: theme.key, enabled: true },
      order: [literal('RAND()')],
      limit: QUIZ_QUESTION_COUNT,
      attributes: ['id', 'question', 'optionsJson']
    })
    if (pool.length < QUIZ_QUESTION_COUNT) {
      throw new BusinessError(`题库题目不足（${theme.name} 仅 ${pool.length} 题），请联系管理员补充题库`)
    }
    const row = await AiQuiz.create({
      theme: theme.key,
      nickname: cleanNickname ?? null,
      ownerToken: randomBytes(16).toString('hex'),
      status: 'questioning',
      questionCount: QUIZ_QUESTION_COUNT,
      questionsJson: pool.map((p, i) => ({ index: i, question: p.question, options: p.optionsJson })),
      answersJson: []
    })
    info(`[AiQuiz] 会话创建（题库抽题）theme=${theme.key} id=${row.id}`)
    return {
      id: row.id,
      theme: theme.key,
      themeName: theme.name,
      questionCount: QUIZ_QUESTION_COUNT,
      ownerToken: row.ownerToken,
      questions: row.questionsJson
    }
  }

  /** 批量提交答案（一次性整卷作答；全量覆盖，index/choice 合法性逐条校验） */
  async answerAll(id: string, ownerToken: string, answers: Array<{ index: number; choice: number }>) {
    const row = await this.requireOwned(id, ownerToken)
    const questions = row.questionsJson ?? []
    if (!Array.isArray(answers) || answers.length !== questions.length) {
      throw new BusinessError(`答案数量不完整（${answers?.length ?? 0}/${questions.length}）`)
    }
    const seen = new Set<number>()
    for (const a of answers) {
      if (!Number.isInteger(a.index) || a.index < 0 || a.index >= questions.length) throw new BusinessError('题目序号不合法')
      if (!Number.isInteger(a.choice) || a.choice < 0 || a.choice >= 4) throw new BusinessError('选项不合法')
      if (seen.has(a.index)) throw new BusinessError('答案存在重复题目')
      seen.add(a.index)
    }
    const next = answers
      .map((a) => ({ index: a.index, choice: a.choice, text: questions[a.index].options[a.choice] }))
      .sort((a, b) => a.index - b.index)
    await AiQuiz.update(
      { answersJson: next, status: 'answered' },
      { where: { id: row.id } }
    )
    return { finished: true }
  }

  /** 触发分析（答完才可分析；成功仅一次，失败置 failed 可重试；受每日 LLM 分析限额约束） */
  async analyze(id: string, ownerToken: string, ip: string) {
    if (!checkRate('analyze', ip)) throw new BusinessRateError('操作过于频繁，请稍后再试')
    const row = await this.requireOwned(id, ownerToken)
    if (row.analysis) return row.analysis
    // 每日 LLM 分析总限额（题库化后 analyze 是唯一 LLM 消耗点）
    if ((await getTodayQuotaCount()) >= QUIZ_DAILY_QUOTA_LIMIT) {
      throw new BusinessRateError(`今日分析额度已用完（${QUIZ_DAILY_QUOTA_LIMIT}/${QUIZ_DAILY_QUOTA_LIMIT}），明天再来吧`)
    }
    const answers = row.answersJson ?? []
    if (answers.length < row.questionCount) throw new BusinessError('尚未完成全部答题')
    const questions = row.questionsJson ?? []
    const theme = isQuizTheme(row.theme)
    if (!theme) throw new BusinessError('会话主题异常')
    const startedAt = row.createdAt ? new Date(row.createdAt).getTime() : Date.now()
    try {
      const qas = answers.map((a) => ({
        question: questions[a.index]?.question ?? '',
        options: questions[a.index]?.options ?? [],
        text: a.text
      }))
      const analysis = await analyzeWithRetry(theme, row.nickname ?? '', qas)
      await incrTodayQuotaBy(1)
      await AiQuiz.update(
        {
          analysis,
          status: 'analyzed',
          llmProvider: process.env.AI_REVIEW_PROVIDER || 'auto',
          durationMs: Date.now() - startedAt
        },
        { where: { id: row.id } }
      )
      info(`[AiQuiz] 分析完成 id=${row.id} title=${analysis.title}`)
      return analysis
    } catch (e) {
      await AiQuiz.update({ status: 'failed' }, { where: { id: row.id } })
      logError(`[AiQuiz] 分析失败 id=${row.id}: ${getErrorMessage(e)}`)
      throw e
    }
  }

  /** 详情（匿名侧凭 ownerToken；结果页刷新恢复用） */
  async detail(id: string, ownerToken: string) {
    const row = await this.requireOwned(id, ownerToken)
    const questions = row.questionsJson ?? []
    const answers = row.answersJson ?? []
    return {
      id: row.id,
      theme: row.theme,
      themeName: isQuizTheme(row.theme)?.name ?? row.theme,
      nickname: row.nickname,
      status: row.status,
      questionCount: row.questionCount,
      questions,
      answers,
      analysis: row.analysis
    }
  }

  /** 后台记录列表（分页 + 主题/状态筛选，不含 ownerToken；schema 查询下沉 AiQuizRepository，并行分页） */
  async adminList(params: { current: number; size: number; theme?: string; status?: string }) {
    const { records: rows, total } = await new AiQuizRepository().pageAdminRecords({
      current: params.current,
      size: params.size,
      theme: params.theme,
      status: params.status
    })
    return {
      records: rows.map((r) => (r as any).toJSON()),
      total,
      current: params.current,
      size: params.size
    }
  }

  /** 后台完整详情（含题目/答案/分析） */
  async adminDetail(id: string) {
    const row = await AiQuiz.findByPk(id, { attributes: { exclude: ['ownerToken'] } })
    if (!row) throw new BusinessError('记录不存在', 404)
    return row.toJSON()
  }

  /** 会话存在性 + 归属校验（匿名侧统一入口） */
  private async requireOwned(id: string, ownerToken: string) {
    if (!/^[0-9a-fA-F]{32}$/.test(id) || !/^[0-9a-fA-F]{32}$/.test(ownerToken || '')) {
      throw new BusinessError('会话不存在或凭证无效', 404)
    }
    const row = await AiQuiz.findByPk(id)
    if (!row || row.ownerToken !== ownerToken) throw new BusinessError('会话不存在或凭证无效', 404)
    return row
  }
}

// ==================== 业务错误 ====================
// 总案 P4 收编：本地双类（statusCode 字段版）迁移到 @behind/utils 统一错误家族（code 字段 +
// statusCode getter 别名），此处 re-export 维持 controller `from '@/service/AiQuiz'` 导入路径不变

import { BusinessError, BusinessRateError } from '@behind/utils'

export { BusinessError, BusinessRateError }

export const aiQuizService = new AiQuizService()
